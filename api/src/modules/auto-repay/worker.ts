import { config } from '../../config';
import { db } from '../../db/knex';
import { accrueLocked } from '../../jobs/accrue-late-fees';
import { clock } from '../../lib/clock';
import { logger } from '../../lib/logger';
import type { LoanRow } from '../loans/loan.types';
import { settleLoan } from '../repayments/repayment.service';
import { lockWalletById } from '../wallets/wallet.repository';
import { dueAt, nextSlot, type Plan } from './plan';

type Options = { afterDebit?: () => Promise<void> };

async function collect(candidate: Plan, options: Options) {
  return db.transaction(async trx => {
    const wallet = await lockWalletById(candidate.wallet_id, trx);
    if (!wallet) throw new Error('Missing wallet');
    const loan = await trx<LoanRow>('loans')
      .where({ id: candidate.loan_id, wallet_id: wallet.id }).forUpdate().first();
    if (!loan) throw new Error('Missing loan');
    const plan = await trx<Plan>('auto_repay').where({ loan_id: loan.id }).forUpdate().first();
    const at = clock.now();
    if (!plan?.enabled || !plan.next_at || plan.next_at > at ||
        plan.next_at.getTime() !== candidate.next_at?.getTime()) return false;

    const slot = plan.next_at;
    await accrueLocked(trx, loan, at);
    const amount = loan.status === 'closed' ? 0 : dueAt(loan, slot);
    if (amount > 0) {
      const frozen = wallet.status !== 'active';
      const paid = frozen ? 0 : Math.max(0, Math.min(wallet.balance, amount));
      const reference = paid > 0
        ? await settleLoan(trx, loan, wallet, paid, 'auto_collect', at, options.afterDebit)
        : null;
      const [result, reason] = frozen ? ['failed', 'Wallet is frozen']
        : !paid ? ['nothing_collected', 'No funds available']
        : paid < amount ? ['partial', 'Collected the available balance']
        : ['collected', 'Paid the amount due'];
      await trx('auto_attempts').insert({
        loan_id: loan.id, user_id: loan.user_id, reference, scheduled_at: slot, attempted_at: at,
        amount_attempted: amount, amount_collected: paid, result, reason,
      });
    }
    // A delayed poll can land on a retry boundary. Never schedule that instant twice.
    const next = nextSlot(loan, at, at);
    await trx('auto_repay').where({ loan_id: loan.id }).update({ next_at: next, enabled: Boolean(next) });
    return amount > 0;
  });
}

export async function runAutoRepay(options: Options = {}) {
  if (!config.autoRepay) return 0;
  let count = 0;
  const cutoff = clock.now();
  let cursor: Plan | undefined;
  for (;;) {
    const query = db<Plan>('auto_repay').where('next_at', '<=', cutoff).where('enabled', 1);
    if (cursor) {
      const { next_at, loan_id } = cursor;
      query.andWhere(q => q.where('next_at', '>', next_at!)
        .orWhere(sub => sub.where('next_at', next_at!).andWhere('loan_id', '>', loan_id)));
    }
    const page: Plan[] = await query.orderBy('next_at').orderBy('loan_id').limit(128);
    if (!page.length) return count;
    for (let i = 0; i < page.length; i += 8) {
      const outcomes = await Promise.allSettled(page.slice(i, i + 8).map(row => collect(row, options)));
      for (const outcome of outcomes) {
        if (outcome.status === 'fulfilled') count += Number(outcome.value);
        else if (options.afterDebit) throw outcome.reason;
        else logger.error({ err: outcome.reason }, 'collection rolled back, retry on next poll');
      }
    }
    cursor = page.at(-1);
  }
}
