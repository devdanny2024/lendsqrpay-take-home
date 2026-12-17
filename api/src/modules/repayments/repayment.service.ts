import type { Knex } from 'knex';
import { accrueLocked } from '../../jobs/accrue-late-fees';
import { db } from '../../db/knex';
import { clock } from '../../lib/clock';
import { toDateString } from '../../lib/dates';
import { nextSlot, type Plan } from '../auto-repay/plan';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../lib/errors';
import { generateReference } from '../../lib/ids';
import { roundMoney } from '../../lib/money';
import type { AuthenticatedUser } from '../auth/auth.types';
import { presentLoanDetail, parseSchedule } from '../loans/loan.presenter';
import type { LoanRow } from '../loans/loan.types';
import { allocateRepayment, nextDueDate } from '../loans/schedule';
import type { RepaymentInput } from '../loans/loan.schemas';
import { insertLedgerEntries } from '../wallets/ledger.repository';
import { lockWalletById, setWalletBalance, type WalletRow } from '../wallets/wallet.repository';

export type RepaymentSource = 'manual' | 'auto_collect';

export async function settleLoan(
  trx: Knex.Transaction,
  loan: LoanRow,
  wallet: WalletRow,
  amount: number,
  source: RepaymentSource,
  paidAt = clock.now(),
  afterDebit?: () => Promise<void>,
): Promise<string> {
  const { schedule } = allocateRepayment(parseSchedule(loan.schedule), amount, paidAt);
  const amountPaid = roundMoney(loan.amount_paid + amount);
  const fullyRepaid = amountPaid >= loan.total_repayable;
  const upcoming = nextDueDate(schedule);
  const reference = generateReference('RPY');

  await setWalletBalance(wallet.id, roundMoney(wallet.balance - amount), trx);
  await insertLedgerEntries(
    [
      {
        wallet_id: wallet.id,
        direction: 'debit',
        amount,
        category: 'loan_repayment',
        reference,
        narration: source === 'auto_collect' ? `Auto-collection for loan ${loan.reference}` : `Repayment for loan ${loan.reference}`,
      },
    ],
    trx,
  );
  await afterDebit?.();
  await trx('repayments').insert({ reference, loan_id: loan.id, wallet_id: wallet.id, amount, source });

  const today = toDateString(paidAt);
  const status = fullyRepaid ? 'closed' : upcoming && upcoming < today ? 'overdue' : 'active';
  await trx('loans')
    .where({ id: loan.id })
    .update({
      schedule: JSON.stringify(schedule),
      amount_paid: amountPaid,
      next_due_date: fullyRepaid ? null : upcoming,
      status,
      closed_at: fullyRepaid ? paidAt : null,
    });

  Object.assign(loan, { amount_paid: amountPaid, schedule, status, next_due_date: upcoming });
  return reference;
}

export async function repayLoan(user: AuthenticatedUser, loanId: number, input: RepaymentInput) {
  const seen = await db('loans').where({ id: loanId, user_id: user.id }).first('amount_paid');
  if (!seen) throw new NotFoundError('Loan');
  return db.transaction(async (trx) => {
    const wallet = await lockWalletById(user.walletId, trx);
    if (!wallet) {
      throw new NotFoundError('Wallet');
    }
    const loan = await trx<LoanRow>('loans').where({ id: loanId, user_id: user.id, wallet_id: wallet.id }).forUpdate().first();
    if (!loan) {
      throw new NotFoundError('Loan');
    }
    if (loan.amount_paid !== seen.amount_paid) {
      throw new ConflictError('LOAN_CHANGED', 'Another payment completed. Check the new amount before paying.');
    }
    if (loan.status === 'closed') {
      throw new BusinessRuleError('LOAN_CLOSED', 'This loan is already fully repaid');
    }

    await accrueLocked(trx, loan, clock.now());
    const outstanding = roundMoney(loan.total_repayable - loan.amount_paid);
    if (input.amount > outstanding) {
      throw new BusinessRuleError('OVERPAYMENT', `You only owe NGN ${outstanding.toFixed(2)} on this loan`);
    }

    if (wallet.balance < input.amount) {
      throw new BusinessRuleError('INSUFFICIENT_FUNDS', 'Your wallet balance is too low for this repayment');
    }

    const reference = await settleLoan(trx, loan, wallet, input.amount, 'manual');
    const plan = await trx<Plan>('auto_repay').where({ loan_id: loan.id }).first();
    if (plan?.enabled && plan.next_at && (!loan.next_due_date || String(loan.next_due_date) > toDateString(plan.next_at))) {
      const next = nextSlot(loan, clock.now());
      await trx('auto_repay').where({ loan_id: loan.id }).update({ enabled: Boolean(next), next_at: next });
    }
    const updated = await trx<LoanRow>('loans').where({ id: loan.id }).first();
    return { reference, amount: input.amount, loan: presentLoanDetail(updated as LoanRow) };
  });
}
