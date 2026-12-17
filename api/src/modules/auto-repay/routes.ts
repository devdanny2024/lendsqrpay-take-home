import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/knex';
import { clock } from '../../lib/clock';
import { BusinessRuleError, NotFoundError } from '../../lib/errors';
import { authenticate, requireUser } from '../../middleware/authenticate';
import { input, validate } from '../../middleware/validate';
import { loanIdParamsSchema } from '../loans/loan.schemas';
import type { LoanRow } from '../loans/loan.types';
import { lockWalletById } from '../wallets/wallet.repository';
import { nextSlot, preview, type Plan } from './plan';

export const autoRouter = Router();
const path = '/loans/:id/auto-repay';
const toggle = z.object({ enabled: z.boolean() }).strict();

autoRouter.put(path, authenticate, validate('params', loanIdParamsSchema), validate('body', toggle), async (req, res) => {
  const user = requireUser(req);
  const { id } = input(req, 'params', loanIdParamsSchema);
  const { enabled } = input(req, 'body', toggle);
  const nextAttempt = await db.transaction(async trx => {
    await lockWalletById(user.walletId, trx);
    const loan = await trx<LoanRow>('loans').where({ id, user_id: user.id }).forUpdate().first();
    if (!loan) throw new NotFoundError('Loan');
    if (enabled && loan.status === 'closed') throw new BusinessRuleError('LOAN_CLOSED', 'Loan is closed');
    const current = await trx<Plan>('auto_repay').where({ loan_id: id }).first();
    if (enabled && current?.enabled) return preview(loan, current.next_at);
    const last = await trx('auto_attempts').where({ loan_id: id }).orderBy('scheduled_at', 'desc').first();
    const next = enabled ? nextSlot(loan, clock.now(), last?.scheduled_at) : null;
    await trx('auto_repay').insert({ loan_id: id, wallet_id: loan.wallet_id, enabled, next_at: next })
      .onConflict('loan_id').merge(['enabled', 'next_at']);
    return preview(loan, next);
  });
  res.json({ data: { enabled, nextAttempt } });
});

const columns = ['id', 'scheduled_at as scheduledAt', 'amount_attempted as amountAttempted',
  'amount_collected as amountCollected', 'result', 'reason'];

autoRouter.get(path + '/attempts', authenticate, validate('params', loanIdParamsSchema), async (req, res) => {
  const { id } = input(req, 'params', loanIdParamsSchema);
  const user = requireUser(req);
  if (!await db('loans').where({ id, user_id: user.id }).first('id')) throw new NotFoundError('Loan');
  const data = await db('auto_attempts').select(columns)
    .where({ loan_id: id, user_id: user.id }).orderBy('scheduled_at', 'desc');
  res.json({ data });
});

// Every attempt is also its owner's durable in-app notification.
autoRouter.get('/notifications', authenticate, async (req, res) => {
  const data = await db('auto_attempts').where({ user_id: requireUser(req).id })
    .select(...columns, 'loan_id as loanId', 'attempted_at as createdAt', 'reason as message')
    .orderBy('id', 'desc');
  res.json({ data });
});
