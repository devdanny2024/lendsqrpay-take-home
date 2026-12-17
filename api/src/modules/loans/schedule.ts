import { splitPaid } from './allocation';
import Decimal from 'decimal.js';
import { addMonths, toDateString } from '../../lib/dates';
import { fromKobo, roundMoney, toKobo } from '../../lib/money';
import type { Instalment } from './loan.types';

export interface LoanTermsInput {
  principal: number;
  tenureMonths: number;
  monthlyInterestRate: number;
  startDate: Date;
}

export interface LoanTerms {
  principal: number;
  interestRate: number;
  interest: number;
  totalRepayable: number;
  schedule: Instalment[];
}

export function buildLoanTerms({ principal, tenureMonths, monthlyInterestRate, startDate }: LoanTermsInput): LoanTerms {
  const interest = new Decimal(principal).mul(monthlyInterestRate).mul(tenureMonths)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
  const totalRepayable = roundMoney(principal + interest);

  return {
    principal,
    interestRate: monthlyInterestRate,
    interest,
    totalRepayable,
    schedule: buildRepaymentSchedule({ principal, interest, tenureMonths, startDate }),
  };
}

export function buildRepaymentSchedule({
  principal,
  interest,
  tenureMonths,
  startDate,
}: {
  principal: number;
  interest: number;
  tenureMonths: number;
  startDate: Date;
}): Instalment[] {
  const share = (total: number, index: number) => {
    const regular = Math.round(total / tenureMonths);
    return index === tenureMonths - 1 ? total - regular * index : regular;
  };

  return Array.from({ length: tenureMonths }, (_, index) => {
    const amount = share(toKobo(principal) + toKobo(interest), index);
    const capital = share(toKobo(principal), index);
    return {
      number: index + 1,
      dueDate: toDateString(addMonths(startDate, index + 1)),
      principal: fromKobo(capital),
      interest: fromKobo(amount - capital),
      amount: fromKobo(amount),
      amountPaid: 0,
      lateFee: 0,
      lateFeePaid: 0,
      principalPaid: 0,
      interestPaid: 0,
      status: 'pending' as const,
      paidAt: null,
    };
  });
}

export function outstandingOnSchedule(schedule: Instalment[]): number {
  return roundMoney(schedule.reduce((total, instalment) => total + (instalment.amount - instalment.amountPaid), 0));
}

export function allocateRepayment(
  schedule: Instalment[],
  amount: number,
  paidAt: Date,
): { schedule: Instalment[]; allocated: number } {
  let remaining = amount;
  const updated = schedule.map((instalment) => {
    if (remaining <= 0 || instalment.status === 'paid') {
      return instalment;
    }
    const due = roundMoney(instalment.amount - instalment.amountPaid);
    const applied = Math.min(due, remaining);
    remaining = roundMoney(remaining - applied);
    const amountPaid = roundMoney(instalment.amountPaid + applied);
    const fullyPaid = amountPaid >= instalment.amount;
    return splitPaid({
      ...instalment,
      amountPaid,
      status: fullyPaid ? ('paid' as const) : ('partially_paid' as const),
      paidAt: fullyPaid ? paidAt.toISOString() : instalment.paidAt,
    });
  });

  return { schedule: updated, allocated: roundMoney(amount - remaining) };
}

export function nextDueDate(schedule: Instalment[]): string | null {
  return schedule.find((instalment) => instalment.status !== 'paid')?.dueDate ?? null;
}
