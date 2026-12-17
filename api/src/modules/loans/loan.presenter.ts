import { isPastDue, toDateString } from '../../lib/dates';
import { roundMoney } from '../../lib/money';
import type { Instalment, LoanRow } from './loan.types';
import { splitPaid } from './allocation';
import { clock } from '../../lib/clock';

export function parseSchedule(schedule: LoanRow['schedule']): Instalment[] {
  const rows = typeof schedule === 'string' ? (JSON.parse(schedule) as Instalment[]) : schedule;
  return rows.map(splitPaid);
}

export function normaliseDate(value: string | Date | null): string | null {
  if (!value) {
    return null;
  }
  return value instanceof Date ? toDateString(value) : value;
}

export function presentLoanSummary(loan: LoanRow) {
  return {
    id: loan.id,
    reference: loan.reference,
    principal: loan.principal,
    totalRepayable: loan.total_repayable,
    amountPaid: loan.amount_paid,
    outstanding: roundMoney(loan.total_repayable - loan.amount_paid),
    tenureMonths: loan.tenure_months,
    status: loan.status,
    nextDueDate: normaliseDate(loan.next_due_date),
    disbursedAt: loan.disbursed_at,
  };
}

export function presentLoanDetail(loan: LoanRow, now: Date = clock.now()) {
  const schedule = parseSchedule(loan.schedule);
  return {
    ...presentLoanSummary(loan),
    interestRate: loan.interest_rate,
    interest: loan.interest,
    closedAt: loan.closed_at,
    schedule: schedule.map((instalment) => ({
      ...instalment,
      overdue: instalment.status !== 'paid' && isPastDue(instalment.dueDate, now),
    })),
  };
}
