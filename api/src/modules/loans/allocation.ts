import { fromKobo, toKobo } from '../../lib/money';
import type { Instalment } from './loan.types';

// The previous API updates amountPaid but leaves any additional JSON fields alone.
// Only the new money can pay fees. Earlier payments keep their original allocation.
export function splitPaid(row: Instalment) {
  const lateFee = toKobo(row.lateFee ?? 0);
  const fees = toKobo(row.lateFeePaid ?? 0);
  const interest = toKobo(row.interestPaid ?? 0);
  const principal = toKobo(row.principalPaid ?? 0);
  const delta = toKobo(row.amountPaid) - fees - interest - principal;
  const toFees = Math.min(delta, lateFee - fees);
  const toInterest = Math.min(delta - toFees, toKobo(row.interest) - interest);
  return {
    ...row,
    lateFee: fromKobo(lateFee),
    lateFeePaid: fromKobo(fees + toFees),
    interestPaid: fromKobo(interest + toInterest),
    principalPaid: fromKobo(principal + delta - toFees - toInterest),
  };
}
