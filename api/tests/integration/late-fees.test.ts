import { db } from '../../src/db/knex';
import { clock } from '../../src/lib/clock';
import { accrueLateFees } from '../../src/jobs/accrue-late-fees';
import { getLoan } from '../../src/modules/loans/loan.service';
import { repayLoan } from '../../src/modules/repayments/repayment.service';
import { closeConnections, createUserWithWallet, resetDatabase } from '../helpers/factories';

async function legacyLoan() {
  const { user } = await createUserWithWallet(20000);
  const schedule = ['2026-01-01', '2026-02-01'].map((dueDate, i) => ({
    number: i + 1, dueDate, amount: 1101, interest: 100, principal: 1001, amountPaid: 0,
    status: 'pending', paidAt: null,
  }));
  const [id] = await db('loans').insert({
    user_id: user.id, wallet_id: user.walletId, reference: 'LN-OLD', principal: 2002,
    tenure_months: 2, interest_rate: 0.05, interest: 200, total_repayable: 2202,
    status: 'overdue', next_due_date: '2026-01-01', schedule: JSON.stringify(schedule),
    disbursed_at: new Date('2025-12-01T10:00Z'),
  });
  return { user, id: Number(id) };
}

beforeEach(resetDatabase);
afterEach(() => clock.unfreeze());
afterAll(closeConnections);

it('charges half up every Lagos midnight, including two concurrent backfills', async () => {
  const { id, user } = await legacyLoan();
  clock.freeze(new Date('2026-01-01T22:59:59Z'));
  await accrueLateFees();
  expect((await getLoan(user, id)).outstanding).toBe(2202);
  clock.freeze(new Date('2026-01-02T23:00Z'));
  await Promise.all([accrueLateFees(), accrueLateFees()]);
  await accrueLateFees();
  expect(await db('loan_fee_days').where({ loan_id: id })).toHaveLength(2);
  const loan = await getLoan(user, id);
  expect(loan.outstanding).toBe(2212.02);
  expect(loan.schedule[0]).toMatchObject({ lateFee: 10.02, lateFeePaid: 0, interestPaid: 0, principalPaid: 0 });
  await repayLoan(user, id, { amount: 210.02 });
  expect((await getLoan(user, id)).schedule[0]).toMatchObject({
    lateFeePaid: 10.02, interestPaid: 100, principalPaid: 100,
  });
  clock.freeze(new Date('2026-01-03T23:00Z'));
  await accrueLateFees();
  expect((await getLoan(user, id)).schedule[0]).toMatchObject({ lateFee: 14.53, principalPaid: 100 });
});

it('uses current unpaid principal for historical days and reconciles legacy payment deltas', async () => {
  const { id, user } = await legacyLoan();
  async function oldPayment(amountPaid: number) {
    const { schedule } = await db('loans').where({ id }).first();
    Object.assign(schedule[0], { amountPaid, status: 'partially_paid' });
    await db('loans').where({ id }).update({ amount_paid: amountPaid, schedule: JSON.stringify(schedule) });
  }
  await oldPayment(101);
  clock.freeze(new Date('2026-01-04T12:00Z'));
  await accrueLateFees();
  await oldPayment(111);
  const loan = await getLoan(user, id);
  expect(loan.schedule[0]).toMatchObject({ principalPaid: 1, interestPaid: 100, lateFee: 15, lateFeePaid: 10 });
  await repayLoan(user, id, { amount: 6 });
  const updated = await db('loans').where({ id }).first();
  expect(updated.schedule[0]).toMatchObject({ amountPaid: 117, amount: 1116, lateFeePaid: 15, principalPaid: 2 });
  expect(updated.total_repayable - updated.amount_paid).toBe(2100);
});

it('caps fees on the original amount and clears the oldest principal before later fees', async () => {
  const { id, user } = await legacyLoan();
  clock.freeze(new Date('2026-05-01T12:00Z'));
  await accrueLateFees();
  await repayLoan(user, id, { amount: 1322.20 });
  const loan = await getLoan(user, id);
  expect(loan.schedule[0]).toMatchObject({ status: 'paid', principalPaid: 1001, lateFeePaid: 220.20 });
  expect(loan.schedule[1]).toMatchObject({ lateFee: 220.20, lateFeePaid: 1, interestPaid: 0 });
});
