# Collecting the right amount

## What both APIs see

Moving installments to a new table would make reporting easier. During a rolling deploy the shipped API would still write only JSON. Keeping two writable schedules in sync would require a trigger or a write pause. I kept one schedule and added a daily fee journal. The cost is rewriting up to six rows of JSON per payment.

The old API reads `amount`, `amountPaid` and `total_repayable`. They include fees. Face value stays recoverable as principal plus interest. The old writer preserves extra fields. On read, split only the difference between `amountPaid` and the three paid counters, oldest first, fee then interest then principal. This keeps a fee charged today from consuming yesterday's principal payment. New payments catch up fees under the loan lock before allocation.

## Rollout

1. Expand with `npm run migrate`. Keep the existing fleet serving. Deploy compatible readers and writers with Auto-repay off.
2. Run `npm run job -- migrate-schedules`. It locks one open loan at a time, reconciles the last split, initializes payment counters and backfills from the day after each due date using today's unpaid principal. Both versions can read and pay during this step.
3. Drain legacy writers, rerun the migration job to catch new loans, then run `npm run migrate:contract`. This separate migration checks for split fields on open schedules. Drop that check before rolling back to legacy origination. Preserve the journal and totals.

## Finance

Filter `loan_fee_days` by loan and installment, ordered by Lagos business day. Each row records unpaid principal, cap, charge and rule version. For v1, divide unpaid kobo by 200, round half up and take the smaller of that and the remaining cap. The cap is one fifth of the original installment, rounded once. Sum the rows to check `lateFee`. Each day has a unique key and commits with the updated schedule.
