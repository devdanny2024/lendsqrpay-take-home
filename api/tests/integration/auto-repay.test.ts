import request from 'supertest';
import { createApp } from '../../src/app';
import { db } from '../../src/db/knex';
import { clock } from '../../src/lib/clock';
import { buildLoanTerms } from '../../src/modules/loans/schedule';
import { repayLoan } from '../../src/modules/repayments/repayment.service';
import { runAutoRepay } from '../../src/modules/auto-repay/worker';
import { closeConnections, createUserWithWallet, resetDatabase, walletBalance } from '../helpers/factories';

vi.mock('../../src/config', async importOriginal => {
  const { config } = await importOriginal<typeof import('../../src/config')>();
  return { config: { ...config, autoRepay: true } };
});

const app = createApp();
const now = (time: string) => clock.freeze(new Date('2026-04-' + time + 'Z'));
const path = '/loans/1/auto-repay';

async function arrange(balance: number) {
  now('01T06:55');
  const { user, token } = await createUserWithWallet(balance);
  const startDate = new Date('2026-03-01T12:00Z');
  const terms = buildLoanTerms({ principal: 10000, tenureMonths: 2, monthlyInterestRate: 0.05, startDate });
  await db('loans').insert({
    id: 1, user_id: user.id, wallet_id: user.walletId, reference: 'LN-RACE', principal: 10000,
    tenure_months: 2, interest_rate: 0.05, interest: 1000, total_repayable: 11000, status: 'active',
    next_due_date: '2026-04-01', schedule: JSON.stringify(terms.schedule), disbursed_at: startDate,
  });
  const auth = 'Bearer ' + token;
  const toggle = (enabled: boolean) => request(app).put(path).set('Authorization', auth).send({ enabled }).expect(200);
  const attempts = () => request(app).get(path + '/attempts').set('Authorization', auth).expect(200);
  const first = await toggle(true);
  expect(first.body.data).toEqual({ enabled: true, nextAttempt: { at: '2026-04-01T07:00:00.000Z', amount: 5500 } });
  return { user, auth, toggle, attempts };
}

beforeEach(resetDatabase);
afterEach(() => clock.unfreeze());
afterAll(closeConnections);

it('lets only one of two workers debit and notifies only the owner', async () => {
  const { user, auth, attempts } = await arrange(20000);
  await runAutoRepay();
  expect((await attempts()).body.data).toEqual([]);
  now('01T07:00');
  await Promise.all([runAutoRepay(), runAutoRepay()]);
  expect(await walletBalance(user.walletId)).toBe(14500);
  expect((await attempts()).body.data).toMatchObject([{ result: 'collected', amountCollected: 5500 }]);
  const stranger = await createUserWithWallet();
  const other = 'Bearer ' + stranger.token;
  await request(app).get(path + '/attempts').set('Authorization', other).expect(404);
  await request(app).put(path).set('Authorization', other).send({ enabled: false }).expect(404);
  expect((await request(app).get('/notifications').set('Authorization', other)).body.data).toEqual([]);
  expect((await request(app).get('/notifications').set('Authorization', auth)).body.data).toHaveLength(1);
});

it('quotes the next morning including the fee and does not retry that afternoon', async () => {
  const { auth, attempts } = await arrange(0);
  now('01T19:00');
  await runAutoRepay();
  const detail = await request(app).get('/loans/1').set('Authorization', auth);
  expect(detail.body.data.autoRepay.nextAttempt).toEqual({ at: '2026-04-02T07:00:00.000Z', amount: 5525 });
  now('02T07:00');
  await runAutoRepay();
  now('02T13:00');
  await runAutoRepay();
  expect((await attempts()).body.data).toHaveLength(2);
});

it('skips a cleared installment if the manual payment wins', async () => {
  const { user, attempts } = await arrange(20000);
  now('01T07:00');
  await repayLoan(user, 1, { amount: 5500 });
  await runAutoRepay();
  expect(await walletBalance(user.walletId)).toBe(14500);
  expect((await attempts()).body.data).toHaveLength(0);
});

it('takes a partial payment, retries twice, then collects the next morning with fees', async () => {
  const { user, attempts } = await arrange(1500);
  for (const time of ['01T07:00', '01T13:00', '01T19:00']) {
    now(time);
    await runAutoRepay();
  }
  now('02T07:00');
  await db('wallets').where({ id: user.walletId }).update({ balance: 5000 });
  await runAutoRepay();
  expect((await attempts()).body.data).toMatchObject([
    { result: 'collected', amountCollected: 4020 },
    { result: 'nothing_collected', amountAttempted: 4000 },
    { result: 'nothing_collected', amountAttempted: 4000 },
    { result: 'partial', amountCollected: 1500 },
  ]);
  expect(await walletBalance(user.walletId)).toBe(980);
});

it('rolls back a crash after debit and safely retries the same slot', async () => {
  const { user, attempts } = await arrange(10000);
  now('01T07:00');
  await expect(runAutoRepay({ afterDebit: async () => { throw new Error('power loss'); } })).rejects.toThrow('power loss');
  expect(await walletBalance(user.walletId)).toBe(10000);
  expect(await db('ledger_entries')).toHaveLength(0);
  expect((await attempts()).body.data).toHaveLength(0);
  await runAutoRepay();
  expect(await walletBalance(user.walletId)).toBe(4500);
});

it('rejects a stale manual payment that waits behind the same collection', async () => {
  const { user } = await arrange(20000);
  now('01T07:00');
  let manual: Promise<unknown> | undefined;
  await runAutoRepay({ afterDebit: async () => {
    manual = repayLoan(user, 1, { amount: 5500 }).catch(err => err.code);
    await new Promise(resolve => setTimeout(resolve, 100));
  } });
  expect(await manual).toBe('LOAN_CHANGED');
  expect(await walletBalance(user.walletId)).toBe(14500);
});

it('finishes the current debit across Lagos midnight and honors a waiting opt-out', async () => {
  const { attempts, toggle } = await arrange(500);
  now('01T22:59:59');
  let disabled: Promise<unknown> | undefined;
  await runAutoRepay({ afterDebit: async () => {
    now('01T23:00:01');
    disabled = toggle(false).then(r => r.body.data);
  } });
  expect(await disabled).toEqual({ enabled: false, nextAttempt: null });
  now('02T07:00');
  await runAutoRepay();
  expect((await attempts()).body.data).toMatchObject([{ result: 'partial', amountAttempted: 5500 }]);
});
