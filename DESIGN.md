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

## Exactly-once collection

The worker reads a due slot, locks wallet, loan and plan in that order, then checks the slot again. A unique loan and slot pair identifies one attempt. Debit, ledger entry, receipt, allocation, next slot and notification commit together. The notification is a view of the attempt itself. A crash before commit rolls back the entire payment. After commit another worker sees a different slot. An opt-out waits behind a running debit. A manual request that waited behind a payment gets a conflict if the amount paid changed.

One slot covers all installments due by that date. A missed poll catches up once, then schedules the next available window. Before rolling out to 40,000 borrowers, partition the queue by wallet so workers spend less time waiting on the same rows. Keep the transaction and unique key as the safety net.
