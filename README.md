# LendsqrPay

LendsqrPay is a wallet and consumer loan service. Borrowers hold an NGN wallet, send money to other LendsqrPay accounts, take short loans that are paid straight into the wallet, and repay them from the wallet balance.

This repository holds the whole product:

| Path | What it is |
| --- | --- |
| `api/` | REST API and background worker. Node.js 22, TypeScript, Express 5, Knex, MySQL 8, Redis |
| `web/` | Borrower dashboard. Next.js 16 (App Router), React 19, TanStack Query, Tailwind CSS 4, shadcn/ui |
| `tools/adjutor-mock/` | Local stand-in for the Adjutor Karma blacklist API |
| `infra/` | Local infrastructure config |

## Review the changes

Start with the demo borrower's open loan. The confirmation shows the next debit in Lagos time, including projected fees. Cancel to leave the setting alone. After a collection, the loan page shows the result and the home page shows a notification. The second borrower has arrears.

The seed intentionally contains historical incidents. See `FIXES.md` for the reconciliation query and repair decisions. `DESIGN.md` covers a rolling deploy and payment recovery. All accounts and funds are synthetic. Use demo credentials only on a shared preview.

## Try the API in Postman

Import `LendsqrPay.postman_collection.json` and run the requests in order with cookies enabled. The first request signs in as the second demo borrower. The remaining checks use that session to read the wallet, transactions, loan schedule, collection attempts and notifications. If the preview moves, update `baseUrl` to the new HTTPS origin.

The final request changes Auto-repay only if you set `allowChanges` to `true`. Check the loan ID and the desired `enabled` value before using it on a test account.

## Quick start

You need Docker with Compose v2.

```bash
export AUTO_REPAY_ENABLED=true  # omit to test the default off state
export PROVIDER_WEBHOOK_SECRET="$(openssl rand -hex 32)"
make up
docker compose exec api npm run migrate
make seed    # resets this local data set
docker compose exec api npm run job -- migrate-schedules
```

Then open http://localhost:3000 and sign in.

| Account | Email | Password |
| --- | --- | --- |
| Demo borrower | `demo@lendsqrpay.test` | `Password123!` |
| Second borrower | `tunde@lendsqrpay.test` | `Password123!` |

Every seeded user has the same password. Re-running `make seed` resets the data.

### Without Docker

```bash
cd api
cp .env.example .env          # set DB_*, REDIS_URL, JWT_SECRET and PROVIDER_WEBHOOK_SECRET
npm ci
npm run migrate
npm run seed
npm run job -- migrate-schedules
npm run dev                   # http://localhost:4000
npm run dev:worker            # in another terminal

node ../tools/adjutor-mock/server.mjs   # http://localhost:4010

cd ../web
cp .env.example .env.local
npm ci
npm run job -- migrate-schedules
npm run dev                   # http://localhost:3000
```

Auto-repay is off unless the API and worker both have `AUTO_REPAY_ENABLED=true`. Restart both after changing the flag. The job runner also accepts `npm run job -- accrue-late-fees`. Use the same ISO `CLOCK_START` for all processes when rehearsing a due date.

## Tests

```bash
make test
```

or, from each package, `npm test`. API tests run against a real MySQL database named `lendsqrpay_test`, which the test setup migrates automatically. The web package uses Vitest with Testing Library.

Run `npm run typecheck` and `npm run build` in both packages. The API tests truncate their own database and clear Redis database 15. Use dedicated local instances.

## Database design

A user owns one wallet. A transfer points to the sending and receiving wallets. Two debits (amount and fee) and one credit share its reference. Funding events use a unique provider and reference pair. A receipt records the result of a transfer retry. An independent lock row serializes each borrower and key even when historical receipts contain duplicates.

A loan belongs to its borrower and wallet. Each repayment links the loan to a ledger debit by reference. The schedule stores at most six installments. One row in `loan_fee_days` explains a daily charge. The key is loan, installment number and Lagos date.

`auto_repay` stores one indexed next slot per loan. `auto_attempts` stores the outcome and, when money moved, the repayment reference. The same row powers the timeline and the borrower's notification. A second delivery queue would need its own retry policy.

## Sample data

The seed script (`api/src/db/seeds`) builds a deterministic snapshot shaped like production:

- 40,000 users, each with one wallet
- 50,000 ledger entries across funding, transfers, fees, disbursements and repayments
- about 6,900 loans: 3,000 overdue, 2,400 active, 1,500 closed

Production holds roughly 50 million ledger rows, so local timings are much smaller than what borrowers see. Use `EXPLAIN` and query counts as well as wall-clock time when you look at performance.

## Architecture

### API

```
api/src
├── app.ts                  Express app: middleware, routers, error handling
├── server.ts               HTTP entry point with graceful shutdown
├── worker.ts               Background worker (overdue sweep)
├── config/                 Environment parsing with zod
├── db/                     Knex and Redis clients, migrations, seed
├── integrations/adjutor/   Karma blacklist client
├── jobs/                   Work run by the worker
├── lib/                    Money, dates, ids, errors, logger
├── middleware/             Auth, validation, rate limiting, request context
└── modules/
    ├── auth/               Signup, login, JWT
    ├── wallets/            Wallet summary, ledger, transaction history
    ├── transfers/          Wallet to wallet transfers and fees
    ├── idempotency/        Stored responses for retried requests
    ├── loans/              Applications, schedules, loan views
    ├── repayments/         Manual repayments
    ├── webhooks/           Funding notifications from the collections provider
    └── health/             Liveness and readiness
```

Money is stored as `DECIMAL(18,2)` naira. `ledger_entries` is the record of every movement of money; each wallet's balance should always equal the sum of its ledger entries. A loan's repayment schedule lives in the `loans.schedule` JSON column.

### Web

The dashboard follows atomic design:

```
web/components
├── atoms/       shadcn/ui primitives and the smallest pieces (Button, Input, Money, Logo)
├── molecules/   small compositions (FormField, StatTile, TransactionItem, NavLink)
├── organisms/   feature blocks (TransferForm, TransactionsList, RepaymentSchedule, Sidebar)
└── templates/   page layouts (AuthTemplate, DashboardTemplate)
```

Pages under `web/app` compose templates and organisms. Data fetching lives in `web/hooks`. `components.json` points shadcn's `ui` alias at `components/atoms`, so `npx shadcn add <component>` drops new primitives in the right place.

The browser never sees the JWT. `app/api/session` exchanges credentials for an httpOnly cookie, and `app/api/backend/[...path]` forwards requests to the API with the token attached. `proxy.ts` redirects signed-out visitors to `/login`.

## Conventions and contracts

These are rules the rest of the business relies on. Changes must keep them true.

**Time.** Business logic reads the time from `src/lib/clock.ts`, never from `new Date()` or the database's `NOW()`. Setting `CLOCK_START` (an ISO timestamp) starts the API, worker and jobs at that instant, and time moves forward from there; staging uses this to rehearse month-end and due dates. Business days are Africa/Lagos calendar days.

**Money.** Amounts at the API boundary are NGN with at most 2 decimal places. Any amount we compute (fees, interest, instalments, splits) rounds half up to the nearest kobo. For every wallet, the balance equals the sum of its ledger entries at all times.

**Idempotency.** `POST /wallet/transfers` takes an `Idempotency-Key` header. For 24 hours, a request with the same key and the same body gets the same status and body as the first response, including 4xx errors. The same key with a different body gets `422 IDEMPOTENCY_KEY_REUSED`. While the first request is still being processed, a repeat gets `409 IDEMPOTENCY_REQUEST_IN_PROGRESS`. 5xx responses are not stored.

**Mobile compatibility.** Version 3 of the mobile app is in the stores and cannot be updated for six weeks. It calls `GET /wallet/transactions?page=&limit=` and reads `data[]` and `meta { page, limit, total, pages }`. That request and response shape must keep working.

**Compliance.** We must never lend to an identity that Karma blacklists. A Karma result older than one hour must not be used for a lending decision. Signup must respond within 5 seconds.

**Funding webhook.** Unsigned events are rejected. The collections provider signs every call with `X-Provider-Signature: sha512=<hex>`, an HMAC-SHA512 of the raw request body keyed with `PROVIDER_WEBHOOK_SECRET`. It retries any non-2xx response for up to 24 hours.

**Migrations.** Migrations run against live production data during deploys, while the previous version of the API is still serving traffic. Migrations that may only run once the previous version is fully drained go in files whose name contains `_contract_`; the pipeline runs those in a separate, later step.

**Jobs.** `npm run job -- <name>` runs a background job once, for example `npm run job -- mark-overdue`. The worker runs the same jobs on a schedule.

## API reference

All endpoints except `/auth/*`, `/health/*` and `/webhooks/*` need `Authorization: Bearer <token>`. Errors look like `{ "error": { "code", "message", "details?", "requestId" } }`.

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/auth/signup` | Creates a user and wallet after a Karma blacklist check |
| `POST` | `/auth/login` | Returns a JWT and the user |
| `GET` | `/wallet` | Balance and account details |
| `GET` | `/wallet/transactions` | `page`, `limit`, `sort` query params |
| `POST` | `/wallet/transfers` | Requires an `Idempotency-Key` header |
| `GET` | `/loans` | The borrower's loans |
| `POST` | `/loans` | `{ principal, tenureMonths }`; disburses into the wallet |
| `GET` | `/loans/:id` | Loan with its repayment schedule |
| `POST` | `/loans/:id/repayments` | `{ amount }`; debits the wallet |
| `PUT` | `/loans/:id/auto-repay` | Boolean `enabled`. Returns the setting and next debit or null |
| `GET` | `/loans/:id/auto-repay/attempts` | Most recent attempt first |
| `GET` | `/notifications` | Signed-in borrower's collection notices |
| `POST` | `/webhooks/funding` | Called by the collections provider when a wallet is funded |
| `GET` | `/health/live`, `/health/ready` | Probes |

## Local services

| Service | Port | Notes |
| --- | --- | --- |
| web | 3000 | Next.js dev server |
| api | 4000 | Reloads on change |
| adjutor-mock | 4010 | `POST /__control/latency {"ms": 2000}` changes response time, `POST /__control/mode {"mode": "ok" \| "error" \| "hang"}` simulates outages, `POST /__control/blacklist {"identity": "..."}` blacklists someone. `fraud@example.ng` and `08099999999` start blacklisted |
| mysql | 3306 | user `lendsqrpay` / `lendsqrpay`, root `root` |
| redis | 6378 | |

## Measuring the morning run

Use a fresh database ending in `_bench`. The script refuses to seed a database that already contains users. From the repository root, with local Compose MySQL running, run these commands once.

```bash
docker compose exec mysql mysql -uroot -proot -e "CREATE DATABASE lendsqrpay_bench; GRANT ALL ON lendsqrpay_bench.* TO 'lendsqrpay'@'%';"
cd api
DB_NAME=lendsqrpay_bench npm run migrate
DB_NAME=lendsqrpay_bench AUTO_REPAY_ENABLED=true npm run bench
```

On a Mac with Node 22.14 and MySQL 8.4 in Colima, two independent processes took **88.93 seconds** for 20,000 funded, single-installment loans due at 08:00 Lagos time. The timer includes process startup and collection, excludes fixture generation, and uses elapsed time while the business clock stays frozen. The workers completed 10,948 and 9,052 collections. SQL verified 20,000 attempts, debit entries, receipts, empty wallets and closed loans. This measures the due queue with no other traffic. Repeat under mixed funding and manual repayment traffic before sizing production.

## Run the assessment stack

Use a fresh checkout on a host with Docker Compose. Keep the environment file and database CA on that host. Do not run the seed command on an existing installation. The two APIs share a signing key, MySQL and Redis. Nginx distributes dashboard requests across them. Two workers poll the same due queue every five seconds.

```bash
export COMPOSE_FILE=compose.assessment.yml
umask 077
test ! -e .env || exit 1
for name in DB_PASSWORD MYSQL_ROOT_PASSWORD JWT_SECRET PROVIDER_WEBHOOK_SECRET
do
  printf '%s=%s\n' "$name" "$(openssl rand -hex 32)"
done > .env
printf 'AUTO_REPAY_ENABLED=true\n' >> .env

docker compose build api1 web karma
docker compose up -d --wait mysql redis karma
docker compose exec -T mysql cat /var/lib/mysql/ca.pem > mysql-ca.pem
chmod 644 mysql-ca.pem
docker compose run --rm --no-deps api1 node dist/db/migrate.js latest
docker compose run --rm --no-deps api1 node dist/db/seeds/run.js
docker compose run --rm --no-deps api1 node dist/jobs/run.js migrate-schedules
docker compose run --rm --no-deps api1 node dist/db/migrate.js contract
docker compose up -d --wait --no-build
docker compose ps
```

No database or API ports are published. To share a temporary HTTPS preview of the web container, run the following commands. A reconnect may change the hostname. Stop the preview service when review ends.

```bash
docker compose --profile preview up -d --build --no-deps preview
docker compose --profile preview logs preview
```

The API readiness probe checks MySQL and Redis. A worker writes a heartbeat after a successful database query. If you replace the API containers, restart the gateway so it resolves the new addresses. For an existing deployment, follow the staged rollout in `DESIGN.md`.
