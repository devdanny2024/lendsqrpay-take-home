import request from 'supertest';
import { createApp } from '../../src/app';
import { db } from '../../src/db/knex';
import { closeConnections, createUserWithWallet, resetDatabase } from '../helpers/factories';

const app = createApp();

describe('wallet endpoints', () => {
  beforeEach(resetDatabase);
  afterAll(closeConnections);

  it('returns the wallet summary for the signed-in user', async () => {
    const owner = await createUserWithWallet(7_500);
    const res = await request(app).get('/wallet').set('Authorization', `Bearer ${owner.token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ accountNumber: owner.accountNumber, balance: 7_500, currency: 'NGN' });
  });

  it('lists transactions newest first with pagination', async () => {
    const owner = await createUserWithWallet(0);
    const other = await createUserWithWallet(0);
    await db('ledger_entries').insert(
      Array.from({ length: 25 }, (_, index) => ({
        wallet_id: owner.user.walletId,
        direction: 'credit',
        amount: 100 + index,
        category: index % 2 === 0 ? 'funding' : 'transfer_in',
        reference: `REF-${index}`,
        counterparty_wallet_id: index % 2 === 0 ? null : other.user.walletId,
        created_at: new Date(Date.UTC(2025, 0, 1 + index)),
      })),
    );

    const res = await request(app)
      .get('/wallet/transactions?page=1&limit=10')
      .set('Authorization', `Bearer ${owner.token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(10);
    expect(res.body.data[0].reference).toBe('REF-24');
    expect(res.body.data[0].counterparty).toBeNull();
    expect(res.body.data[1].counterparty.accountNumber).toBe(other.accountNumber);
    expect(res.body.meta).toEqual({ page: 1, limit: 10, total: 25, pages: 3 });
  });

  it('keeps a second wallet out of both results and totals', async () => {
    const owner = await createUserWithWallet();
    const other = await createUserWithWallet();
    await db('ledger_entries').insert({
      wallet_id: other.user.walletId, direction: 'credit', amount: 700, category: 'funding', reference: 'private',
    });

    const res = await request(app).get('/wallet/transactions')
      .query({ walletId: other.user.walletId }).set('Authorization', `Bearer ${owner.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.meta.total).toBe(0);
  });

  it('accepts only ascending and descending order', async () => {
    const owner = await createUserWithWallet();
    const res = await request(app).get('/wallet/transactions?sort=sideways')
      .set('Authorization', `Bearer ${owner.token}`);
    expect(res.status).toBe(422);
  });

  it('uses a fixed number of queries for a full page of counterparties', async () => {
    const { user, token } = await createUserWithWallet();
    const other = await createUserWithWallet();
    await db('ledger_entries').insert(Array.from({ length: 100 }, (_, i) => ({
      wallet_id: user.walletId, counterparty_wallet_id: other.user.walletId,
      amount: 200, direction: 'credit', category: 'transfer_in', reference: 'IN-' + i,
    })));
    const sql: string[] = [];
    const watch = (q: { sql: string }) => { sql.push(q.sql); };
    db.on('query', watch);
    try {
      const res = await request(app).get('/wallet/transactions?page=2&limit=50')
        .set('Authorization', `Bearer ${token}`).expect(200);
      expect(res.body.meta).toEqual({ page: 2, limit: 50, total: 100, pages: 2 });
      expect(res.body.data[0].counterparty.accountNumber).toBe(other.accountNumber);
      expect(sql.length).toBeLessThanOrEqual(3);
    } finally {
      db.off('query', watch);
    }
  });

  it('indexes wallet history in display order', async () => {
    const [indexes] = await db.raw('SHOW INDEX FROM ledger_entries');
    const cols = indexes.filter((i: any) => i.Key_name === 'idx_wallet_history')
      .map((i: any) => i.Column_name);
    expect(cols).toEqual(['wallet_id', 'created_at', 'id']);
  });

  it('rejects requests without a token', async () => {
    const res = await request(app).get('/wallet/transactions');
    expect(res.status).toBe(401);
  });
});
