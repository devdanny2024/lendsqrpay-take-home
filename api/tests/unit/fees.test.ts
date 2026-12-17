import { calculateTransferFee } from '../../src/modules/transfers/fees';

describe('calculateTransferFee', () => {
  it('rounds half a kobo before the fee reaches the wallet', () => {
    expect(calculateTransferFee(2001)).toBe(10.01);
  });

  it('applies the minimum fee to small transfers', () => {
    expect(calculateTransferFee(1_000)).toBe(10);
  });

  it('charges 0.5% in the middle band', () => {
    expect(calculateTransferFee(10_000)).toBe(50);
  });

  it('caps the fee for large transfers', () => {
    expect(calculateTransferFee(500_000)).toBe(100);
  });
});
