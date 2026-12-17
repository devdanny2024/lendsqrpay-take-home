import { addMonths, isPastDue, toDateString } from '../../src/lib/dates';

describe('date helpers', () => {
  it('switches at midnight in Lagos', () => {
    expect(isPastDue('2026-01-31', new Date('2026-01-31T22:59:59.999Z'))).toBe(false);
    expect(isPastDue('2026-01-31', new Date('2026-01-31T23:00Z'))).toBe(true);
  });

  it('adds calendar months', () => {
    expect(toDateString(addMonths(new Date('2025-05-15T00:00:00Z'), 1))).toBe('2025-06-15');
    expect(toDateString(addMonths(new Date('2025-11-30T00:00:00Z'), 3))).toBe('2026-02-28');
  });

  it('detects instalments that are past due', () => {
    expect(isPastDue('2025-06-10', new Date('2025-06-12T12:00:00Z'))).toBe(true);
    expect(isPastDue('2025-06-10', new Date('2025-06-08T12:00:00Z'))).toBe(false);
  });
});
