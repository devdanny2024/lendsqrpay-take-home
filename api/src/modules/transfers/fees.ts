import Decimal from 'decimal.js';
import { config } from '../../config';

export function calculateTransferFee(amount: number): number {
  const { feeRate, feeMin, feeCap } = config.transfers;
  return new Decimal(amount).mul(feeRate).clamp(feeMin, feeCap).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}
