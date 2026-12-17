import type { Knex } from 'knex';
import { db } from '../db/knex';
import { clock } from '../lib/clock';
import { parseDateString, toDateString } from '../lib/dates';
import { fromKobo, toKobo } from '../lib/money';
import { splitPaid } from '../modules/loans/allocation';
import { parseSchedule } from '../modules/loans/loan.presenter';
import type { LoanRow } from '../modules/loans/loan.types';

const DAY = 86_400_000;

function tomorrow(day: string) {
  return new Date(parseDateString(day).getTime() + DAY).toISOString().slice(0, 10);
}

export function applyFees(loanId: number, schedule: ReturnType<typeof splitPaid>[], today: string) {
  const entries = [];
  let added = 0;
  for (const row of schedule) {
    if (row.status === 'paid' || row.dueDate >= today) continue;
    const unpaid = toKobo(row.principal) - toKobo(row.principalPaid);
    const daily = Math.round(unpaid / 200);
    let accrued = toKobo(row.lateFee);
    const cap = Math.round((toKobo(row.amount) - accrued) / 5);
    if (daily <= 0 || accrued >= cap) continue;
    let day = tomorrow(row.feeThrough ?? row.dueDate);
    while (day <= today && accrued < cap) {
      const fee = Math.min(cap - accrued, daily);
      entries.push({
        loan_id: loanId, instalment: row.number, business_day: day, rule: 'v1-50bp-daily-20pct-cap',
        unpaid_principal: fromKobo(unpaid), cap: fromKobo(cap), fee: fromKobo(fee),
      });
      added += fee;
      accrued += fee;
      row.amount = fromKobo(toKobo(row.amount) + fee);
      row.lateFee = fromKobo(accrued);
      row.feeThrough = day;
      day = tomorrow(day);
    }
  }

  return { entries, added };
}

// The caller holds the loan lock. Keep the old API's totals inclusive of fees.
export async function accrueLocked(trx: Knex.Transaction, loan: LoanRow, at: Date, migrate = false) {
  if (loan.status === 'closed') return 0;
  const today = toDateString(at);
  const schedule = parseSchedule(loan.schedule).map(splitPaid);
  const last = schedule.at(-1);
  if (!last) throw new Error('Loan has no installments');

  const sum = (field: 'amount' | 'principal') => schedule.reduce((n, row) => n + toKobo(row[field]), 0);
  const remainder = toKobo(loan.total_repayable) - sum('amount');
  const capital = toKobo(loan.principal) - sum('principal');
  if (Math.abs(remainder) > schedule.length || Math.abs(capital) > schedule.length) {
    throw new Error(`Schedule needs reconciliation for loan ${loan.id}`);
  }
  last.amount = fromKobo(toKobo(last.amount) + remainder);
  last.principal = fromKobo(toKobo(last.principal) + capital);
  last.interest = fromKobo(toKobo(last.interest) + remainder - capital);

  const { entries, added } = applyFees(loan.id, schedule, today);
  if (!migrate && !entries.length && !remainder && !capital) return 0;
  for (let i = 0; i < entries.length; i += 500) {
    await trx('loan_fee_days').insert(entries.slice(i, i + 500));
  }
  loan.total_repayable = fromKobo(toKobo(loan.total_repayable) + added);
  loan.schedule = schedule;
  await trx('loans').where({ id: loan.id }).update({
    schedule: JSON.stringify(schedule), total_repayable: loan.total_repayable,
  });
  return entries.length;
}

export async function accrueLateFees(migrate = false) {
  const at = clock.now();
  let after = 0;
  let days = 0;
  for (;;) {
    const query = db<LoanRow>('loans').whereIn('status', ['active', 'overdue']).where('id', '>', after);
    if (!migrate) query.where('next_due_date', '<', toDateString(at));
    const ids = await query.orderBy('id').limit(200).pluck('id');
    if (!ids.length) return { days };
    for (let i = 0; i < ids.length; i += 5) {
      const batch = await Promise.all(ids.slice(i, i + 5).map(id => db.transaction(async trx => {
        const loan = await trx<LoanRow>('loans').where({ id }).forUpdate().first();
        return loan ? accrueLocked(trx, loan, at, migrate) : 0;
      })));
      days += batch.reduce((a, b) => a + b, 0);
    }
    after = Number(ids.at(-1));
  }
}
