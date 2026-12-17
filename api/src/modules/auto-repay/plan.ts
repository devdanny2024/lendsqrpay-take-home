import { applyFees } from '../../jobs/accrue-late-fees';
import { splitPaid } from '../loans/allocation';
import { toDateString } from '../../lib/dates';
import { sumMoney } from '../../lib/money';
import { parseSchedule } from '../loans/loan.presenter';
import type { LoanRow } from '../loans/loan.types';

export interface Plan {
  loan_id: number;
  wallet_id: number;
  enabled: number;
  next_at: Date | null;
}

export function dueAt(loan: LoanRow, instant: Date) {
  const day = toDateString(instant);
  return sumMoney(parseSchedule(loan.schedule)
    .filter(row => row.dueDate <= day && row.status !== 'paid')
    .map(row => row.amount - row.amountPaid));
}

export function nextSlot(loan: LoanRow, now: Date, last?: Date) {
  const pending = parseSchedule(loan.schedule).filter(row => row.status !== 'paid');
  if (!pending.length || loan.status === 'closed') return null;
  const today = toDateString(now);
  const day = pending[0].dueDate > today ? pending[0].dueDate : today;
  // Lagos observes UTC+1 year round. Only a due date gets afternoon retries.
  const hours = pending.some(row => row.dueDate === day) ? [8, 14, 20] : [8];
  for (const hour of hours) {
    const slot = new Date(`${day}T${String(hour).padStart(2, '0')}:00:00+01:00`);
    if (slot >= now && (!last || slot > last)) return slot;
  }
  return new Date(Date.parse(day + 'T08:00:00+01:00') + 86400000);
}

export function preview(loan: LoanRow, at: Date | null) {
  if (!at) return null;
  const schedule = parseSchedule(loan.schedule).map(splitPaid);
  applyFees(loan.id, schedule, toDateString(at));
  return { at: at.toISOString(), amount: dueAt({ ...loan, schedule }, at) };
}
