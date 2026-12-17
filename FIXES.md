# Incident notes

## LP-106 · Wallet history

A query parameter overrode the wallet in the signed token. The same endpoint also copied unvalidated sort text into SQL. Both the rows and the count now use the signed wallet, and Knex orders by two fixed columns in either direction. Ignoring the extra parameter also avoids revealing whether another wallet exists.

No balances changed. Preserve request logs, compare requested wallet IDs to authenticated owners, and investigate mismatches with the privacy team. A successful read cannot be undone.
