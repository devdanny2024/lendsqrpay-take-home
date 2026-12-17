import { createHash } from 'node:crypto';
import type { Knex } from 'knex';
import { clock } from '../../lib/clock';
import { BusinessRuleError, ConflictError } from '../../lib/errors';
import { db, type Executor } from '../../db/knex';

export interface StoredResponse {
  requestHash: string;
  status: number;
  body: unknown;
}

export function hashRequest(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export async function findStoredResponse(userId: number, key: string, conn: Executor = db) {
  const row = await conn('idempotency_keys')
    .where({ user_id: userId, idempotency_key: key })
    .whereRaw('BINARY idempotency_key = ?', [key])
    .where('created_at', '>', new Date(clock.now().getTime() - 86400000))
    .orderBy('id', 'desc')
    .first<{ request_hash: string; response_status: number; response_body: unknown } | undefined>(
      'request_hash',
      'response_status',
      'response_body',
    );
  if (!row) {
    return undefined;
  }
  return {
    requestHash: row.request_hash,
    status: row.response_status,
    body: typeof row.response_body === 'string' ? JSON.parse(row.response_body) : row.response_body,
  } satisfies StoredResponse;
}

export async function storeResponse(
  userId: number,
  key: string,
  response: StoredResponse,
  conn: Executor = db,
): Promise<void> {
  await conn('idempotency_keys').insert({
    user_id: userId,
    idempotency_key: key,
    request_hash: response.requestHash,
    response_status: response.status,
    response_body: JSON.stringify(response.body),
    created_at: clock.now(),
  });
}

export async function withReceipt(
  userId: number,
  key: string,
  requestHash: string,
  process: (trx: Knex.Transaction) => Promise<Omit<StoredResponse, 'requestHash'>>,
) {
  const lock = { user_id: userId, idempotency_key: key };
  if (!(await db('transfer_locks').where(lock).first())) {
    await db('transfer_locks').insert(lock).onConflict().ignore();
  }

  return db.transaction(async (trx) => {
    try {
      await trx('transfer_locks').where(lock).forUpdate().noWait().first();
    } catch (err) {
      if ((err as { errno?: number }).errno !== 3572) throw err;
      throw new ConflictError('IDEMPOTENCY_REQUEST_IN_PROGRESS', 'This transfer is still in progress');
    }
    const stored = await findStoredResponse(userId, key, trx);
    if (stored) {
      if (stored.requestHash !== requestHash) {
        throw new BusinessRuleError('IDEMPOTENCY_KEY_REUSED', 'This key was used with a different request');
      }
      return { ...stored, replayed: true };
    }

    const result = await process(trx);
    await storeResponse(userId, key, { ...result, requestHash }, trx);
    return { ...result, replayed: false };
  });
}
