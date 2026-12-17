import { Router } from 'express';
import { AppError, ValidationError } from '../../lib/errors';
import { requireUser } from '../../middleware/authenticate';
import { rateLimit } from '../../middleware/rate-limit';
import { hashRequest, withReceipt } from '../idempotency/idempotency.repository';
import { createTransferSchema, idempotencyKeySchema } from './transfer.schemas';
import { createTransfer } from './transfer.service';

export const transferRouter = Router();

transferRouter.post(
  '/',
  rateLimit({ name: 'transfers', limit: 30, windowSeconds: 60, key: (req) => String(req.user?.id) }),
  async (req, res) => {
    const user = requireUser(req);
    const key = idempotencyKeySchema.safeParse(req.header('idempotency-key'));
    if (!key.success) {
      throw new ValidationError([{ path: 'Idempotency-Key', message: 'A valid Idempotency-Key header is required' }]);
    }

    const input = createTransferSchema.safeParse(req.body);
    const hash = hashRequest(input.success ? input.data : req.body ?? null);
    const result = await withReceipt(user.id, key.data, hash, async (trx) => {
      try {
        if (!input.success) {
          throw new ValidationError(input.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
        }
        const data = await trx.transaction((savepoint) => createTransfer(user, input.data, savepoint));
        return { status: 201, body: { data } };
      } catch (err) {
        if (!(err instanceof AppError) || err.status >= 500) throw err;
        const { code, message, details } = err;
        return { status: err.status, body: { error: { code, message, details, requestId: req.id } } };
      }
    });
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    res.status(result.status).json(result.body);
  },
);
