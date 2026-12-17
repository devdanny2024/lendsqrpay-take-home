import { allocateRepayment, buildLoanTerms, nextDueDate } from '../../src/modules/loans/schedule';

describe('buildLoanTerms', () => {
  const startDate = new Date('2025-03-10T09:00:00.000Z');

  it.each([100000, 100000.01, 99999.99, 5000.10])('conserves every kobo on %i across all tenures', principal => {
    for (let tenureMonths = 1; tenureMonths <= 6; tenureMonths++) {
      const terms = buildLoanTerms({ principal, tenureMonths, monthlyInterestRate: 0.05, startDate });
      for (const field of ['amount', 'principal', 'interest'] as const) {
        const total = field === 'amount' ? terms.totalRepayable : terms[field];
        expect(terms.schedule.reduce((sum, row) => sum + Math.round(row[field] * 100), 0))
          .toBe(Math.round(total * 100));
      }
    }
  });

  it('computes flat monthly interest', () => {
    const terms = buildLoanTerms({ principal: 100_000, tenureMonths: 4, monthlyInterestRate: 0.05, startDate });
    expect(terms.interest).toBe(20_000);
    expect(terms.totalRepayable).toBe(120_000);
  });

  it('creates one instalment per month that adds up to the total', () => {
    const terms = buildLoanTerms({ principal: 100_000, tenureMonths: 4, monthlyInterestRate: 0.05, startDate });
    expect(terms.schedule).toHaveLength(4);
    expect(terms.schedule.map((instalment) => instalment.dueDate)).toEqual([
      '2025-04-10',
      '2025-05-10',
      '2025-06-10',
      '2025-07-10',
    ]);
    const sum = terms.schedule.reduce((total, instalment) => total + instalment.amount, 0);
    expect(sum).toBe(terms.totalRepayable);
  });

  it('clamps due dates to the end of shorter months', () => {
    const terms = buildLoanTerms({
      principal: 60_000,
      tenureMonths: 2,
      monthlyInterestRate: 0.05,
      startDate: new Date('2025-01-31T10:00:00.000Z'),
    });
    expect(terms.schedule[0]?.dueDate).toBe('2025-02-28');
    expect(terms.schedule[1]?.dueDate).toBe('2025-03-31');
  });
});

describe('allocateRepayment', () => {
  it('pays the oldest instalment first', () => {
    const { schedule } = buildLoanTerms({
      principal: 100_000,
      tenureMonths: 4,
      monthlyInterestRate: 0.05,
      startDate: new Date('2025-03-10T09:00:00.000Z'),
    });
    const result = allocateRepayment(schedule, 40_000, new Date('2025-04-09T10:00:00.000Z'));
    expect(result.allocated).toBe(40_000);
    expect(result.schedule[0]?.status).toBe('paid');
    expect(result.schedule[1]?.status).toBe('partially_paid');
    expect(result.schedule[1]?.amountPaid).toBe(10_000);
    expect(nextDueDate(result.schedule)).toBe('2025-05-10');
  });
});
