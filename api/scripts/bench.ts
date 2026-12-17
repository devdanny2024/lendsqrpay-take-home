import { strict as assert } from 'node:assert';
import { fork } from 'node:child_process';
import { config } from '../src/config';
import { db } from '../src/db/knex';
import { clock } from '../src/lib/clock';
import { buildLoanTerms } from '../src/modules/loans/schedule';
import { runAutoRepay } from '../src/modules/auto-repay/worker';

const count = 20000;
const due = new Date('2026-06-01T07:00Z');
clock.freeze(due);

async function seed() {
  assert(!await db('users').first(), 'Use an empty, migrated benchmark database');
  const startDate = new Date('2026-05-01T07:00Z');
  const { schedule } = buildLoanTerms({ principal: 10000, tenureMonths: 1, monthlyInterestRate: 0.05, startDate });
  for (let start = 1; start <= count; start += 500) {
    const ids = Array.from({ length: 500 }, (_, i) => start + i);
    await db.transaction(async trx => {
      await trx('users').insert(ids.map(id => ({
        id, first_name: 'Bench', last_name: String(id), password_hash: 'disabled',
        email: id + '@bench.invalid', phone: String(81000000000 + id),
      })));
      await trx('wallets').insert(ids.map(id => ({
        id, user_id: id, balance: 10500, account_number: String(9000000000 + id),
      })));
      await trx('ledger_entries').insert(ids.map(id => ({
        wallet_id: id, amount: 10500, direction: 'credit', category: 'funding', reference: 'F-' + id,
      })));
      await trx('loans').insert(ids.map(id => ({
        id, user_id: id, wallet_id: id, principal: 10000, interest: 500, tenure_months: 1,
        interest_rate: 0.05, total_repayable: 10500, disbursed_at: startDate, status: 'active',
        next_due_date: '2026-06-01', schedule: JSON.stringify(schedule), reference: 'BENCH-' + id,
      })));
      await trx('auto_repay').insert(ids.map(id => ({ loan_id: id, wallet_id: id, enabled: 1, next_at: due })));
    });
  }
}

function worker() {
  return new Promise<void>((resolve, reject) => {
    const child = fork(__filename, ['collect']);
    child.once('error', reject);
    child.once('exit', code => code === 0 ? resolve() : reject(new Error('worker failed')));
  });
}

async function main() {
  assert(config.db.database.endsWith('_bench') && config.autoRepay, 'Set DB_NAME to a *_bench database and enable Auto-repay');
  if (process.argv[2] === 'collect') {
    console.log('Worker', process.pid, 'collected', await runAutoRepay());
    return;
  }
  await seed();
  const start = performance.now();
  await Promise.all([worker(), worker()]);
  const seconds = (performance.now() - start) / 1000;
  const [rows] = await db.raw(`SELECT
    (SELECT COUNT(*) FROM auto_attempts WHERE result = 'collected') attempts,
    (SELECT COUNT(*) FROM loans WHERE status = 'closed') closed,
    (SELECT COUNT(*) FROM wallets WHERE balance = 0) empty_wallets,
    (SELECT COUNT(*) FROM repayments) receipts,
    (SELECT COUNT(*) FROM ledger_entries WHERE direction='debit' AND amount=10500) debits`);
  console.log({ seconds, perSecond: count / seconds, ...rows[0] });
  for (const value of Object.values(rows[0])) assert.equal(Number(value), count);
  assert(seconds <= 900, 'Missed 15 minute target');
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.destroy());
