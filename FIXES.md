# Incident notes

## LP-106 · Wallet history

A query parameter overrode the wallet in the signed token. The same endpoint also copied unvalidated sort text into SQL. Both the rows and the count now use the signed wallet, and Knex orders by two fixed columns in either direction. Ignoring the extra parameter also avoids revealing whether another wallet exists.

No balances changed. Preserve request logs, compare requested wallet IDs to authenticated owners, and investigate mismatches with the privacy team. A successful read cannot be undone.

## LP-101 · Money left behind on rollback

The recipient credit ran on a separate connection. A failed transfer could leave spendable money with no ledger entry. Even on success, debiting a fractional fee and rounding the ledger separately could leave a kobo behind.

Lock both wallets in ID order, round the fee once and commit both balance changes with all three entries. A compensating debit would leave a window to spend the credit and could itself fail. This query includes wallets with no entries. A positive difference means the wallet shows too much.

```sql
SELECT w.id, w.balance,
       COALESCE(SUM(CASE WHEN e.direction = 'credit' THEN e.amount ELSE -e.amount END), 0) AS ledger,
       w.balance - COALESCE(SUM(CASE WHEN e.direction = 'credit' THEN e.amount ELSE -e.amount END), 0) AS difference
FROM wallets w LEFT JOIN ledger_entries e ON e.wallet_id = w.id
GROUP BY w.id, w.balance
HAVING difference <> 0;
```

Run on a consistent snapshot. Compare outliers with transfer receipts and provider statements. Lock and recheck each wallet before correcting its cached balance from a verified ledger. Record the before and after amounts. Escalate spent credits and missing movements to Finance for an approved adjustment.

The 50,000-entry seed returned nine wallets with a combined excess of NGN 18,450.00. Seven had no ledger entries.

## LP-102 · A second tap

Two requests could both miss the receipt, and a crash after a successful debit left no receipt at all. A MySQL row per borrower and key gives concurrent requests an immediate 409 through `NOWAIT`. The transfer and receipt commit together. A savepoint lets us replay validation and business errors for 24 hours without saving server failures. A process-local lock would miss requests that land on another API. The separate lock table tolerates duplicate historical receipts.

Drain the old transfer route before switching traffic. Compare repeated keys and matching transfers with the borrower and Finance. Reverse confirmed duplicates with linked ledger entries, including the fee. Keep the original history.

## LP-108 · Concurrent approvals

Each application checked for open loans before waiting for the wallet. Four callers could all see an empty result. The wallet exists before the first loan, so locking it before the first read serializes approvals across API instances. A unique index on borrower and status would reject repeated closed loans and allow one active plus one overdue loan.

Group active and overdue loans by user and investigate counts above one. Review each disbursement and repayments with Risk before agreeing a reversal or consolidation. Keep the original ledger and suspend duplicate collection during review.

## LP-109 · Karma outages

Requests had no deadline and the process kept every identity forever. Lending also checked only the email. Both paths now check phone and email in parallel with a 3.2 second cancellation deadline. Only the provider's explicit no-match response clears an identity. Fresh checks cost another lookup but avoid stale approvals across processes. A timeout that only stops waiting would still leave sockets open.

Review loans approved from old results or with an unchecked phone. Compare decisions to historical blacklist data with Compliance. An outage now returns a retryable 503 and writes no loan or account.

## LP-104 · Early arrears

The API treated a due date as midnight UTC and the sweep compared it to the database wall clock. Origination also used the UTC date. Both paths now compare calendar dates in Africa/Lagos using the application clock. This keeps the sweep index usable and lets staging replay month-end without changing the database timezone.

Recompute open statuses from the first unpaid due date. Check disbursements in the first Lagos hour against signed schedules. Correct early notices, reverse premature charges with Finance and reissue affected reports.

## LP-110 · Salary-day deadlocks

A manual repayment locked the loan first while a salary credit locked the wallet first. Each could wait on the other. Both now lock wallet then loan. The funding index narrows the rows MySQL examines for arrears. Blind retries would still expose borrowers to the same deadlock at peak time.

MySQL rolls back the victim. Match failed request IDs and provider retries to posted ledger entries and repayment references. Reconcile missing credits with the provider and review duplicate manual retries before reversing anything.

## LP-103 · The missing kobo

Repeating the same rounded split changed the total. Compute interest with decimal half-up rounding, then split in integer kobo. The final payment takes the remainder for principal and total. Changing the loan total to fit the schedule would change the agreement.

The original seed had 535 active, 626 overdue and 327 closed schedules off by up to two kobo. Compare the sum of scheduled amounts with the signed total. For open loans reconcile payments to receipts, leave earlier installments intact and apply the difference to the final unpaid balance under lock. Review closed accounts separately and refund verified excess payments. Never reopen a closed loan over a rounding error.

## LP-105 · Transaction timeouts

History scanned the ledger, sorted matching rows, then ran an owner lookup per counterparty. The wallet, timestamp and ID index supports both sort directions and the exact count. Two left joins preserve entries without a counterparty. Cursor-only pagination would break mobile v3.

On the 50,000-row seed, EXPLAIN for wallet 1 at offset 500 changed from a full scan with filesort (49,939 estimated rows) to a backward index scan (833 estimated rows). A 50-transfer page took 52 queries before and takes two now. Deep offsets still cost work. Monitor the online index build and replica lag. No data repair is needed.

## LP-107 · A stale dashboard

Every detail page shared one query key, and a repayment left cached balances untouched. Each loan now has its own key. After payment the client cancels older reads, uses the returned loan and refreshes the wallet, loan list and transaction pages. A reload alone would still allow the wrong loan to flash on navigation.

Clear cached data on sign-in. This was a display issue. Review any repeated payments made while the balance looked stale against the ledger.

All ten tickets have regression coverage. The repair steps above describe production follow-up, not writes to customer accounts.

## Funding signatures

The funding route accepted unsigned bodies. It now verifies the provider's SHA-512 HMAC against the original bytes before processing a credit. Serializing parsed JSON would change the signed bytes. Match past credits against the provider's settlement report, review unmatched references and rotate any shared default secrets before deployment.
