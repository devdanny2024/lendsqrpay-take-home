import request from 'supertest';
import { createApp } from '../../src/app';
import { db } from '../../src/db/knex';
import { closeConnections, createUserWithWallet, resetDatabase, walletBalance } from '../helpers/factories';

import { clock } from '../../src/lib/clock';

const app = createApp();

describe('POST /wallet/transfers', () => {
  beforeEach(resetDatabase);
  afterAll(closeConnections);

  it('rolls back the recipient credit if the transfer insert fails', async () => {
    const sender = await createUserWithWallet(20000);
    const receiver = await createUserWithWallet();
    await db.raw("ALTER TABLE transfers ADD CONSTRAINT reject_transfer CHECK (amount <> 18450)");
    try {
      const res = await request(app).post('/wallet/transfers')
        .set('Authorization', `Bearer ${sender.token}`).set('Idempotency-Key', 'rollback-123')
        .send({ accountNumber: receiver.accountNumber, amount: 18450 });
      expect(res.status).toBe(500);
      expect(await walletBalance(receiver.user.walletId)).toBe(0);
      expect(await walletBalance(sender.user.walletId)).toBe(20000);
      expect(await db('ledger_entries')).toHaveLength(0);
    } finally {
      await db.raw('ALTER TABLE transfers DROP CHECK reject_transfer');
    }
  });

  afterEach(() => clock.unfreeze());

  async function fixture(balance = 10000) {
    const sender = await createUserWithWallet(balance);
    const receiver = await createUserWithWallet();
    const send = (amount = 1000) => request(app).post('/wallet/transfers')
      .set('Authorization', `Bearer ${sender.token}`).set('Idempotency-Key', 'network-retry')
      .send({ accountNumber: receiver.accountNumber, amount });
    return { send, sender, receiver };
  }

  it('rejects overlapping requests and charges exactly once', async () => {
    const { send, receiver } = await fixture();
    const blocker = await db.transaction();
    await blocker('wallets').where({ id: receiver.user.walletId }).forUpdate();
    const pending = [send(), send()].map((req) => req.then((res) => res));
    try {
      const first = await Promise.race([...pending, new Promise<null>((resolve) => setTimeout(resolve, 1500, null))]);
      expect(first?.status).toBe(409);
      expect(first?.body.error.code).toBe('IDEMPOTENCY_REQUEST_IN_PROGRESS');
    } finally {
      await blocker.rollback();
      await Promise.all(pending);
    }
    expect(await walletBalance(receiver.user.walletId)).toBe(1000);
  });

  it.each([10, 1000])('replays the original rejection for amount %i for 24 hours', async (amount) => {
    clock.freeze(new Date('2026-03-01T00:00Z'));
    const { send, sender } = await fixture(0);
    const first = await send(amount);
    expect(first.status).toBe(422);
    await db('wallets').where({ id: sender.user.walletId }).update({ balance: 5000 });
    clock.freeze(new Date('2026-03-01T23:59:59Z'));
    expect((await send(amount)).body).toEqual(first.body);
    expect((await send(1500)).body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    clock.freeze(new Date('2026-03-02T00:00Z'));
    expect((await send(1500)).status).toBe(201);
  });

  it('rolls back the debit when recording the receipt fails', async () => {
    const { send, sender } = await fixture();
    await db.raw('ALTER TABLE idempotency_keys ADD CONSTRAINT reject_receipt CHECK (response_status <> 201)');
    try {
      expect((await send()).status).toBe(500);
      expect(await walletBalance(sender.user.walletId)).toBe(10000);
    } finally {
      await db.raw('ALTER TABLE idempotency_keys DROP CHECK reject_receipt');
    }
    expect((await send()).status).toBe(201);
  });

  it('moves money between wallets and charges a fee', async () => {
    const sender = await createUserWithWallet(20_000);
    const receiver = await createUserWithWallet(0);

    const res = await request(app)
      .post('/wallet/transfers')
      .set('Authorization', `Bearer ${sender.token}`)
      .set('Idempotency-Key', 'transfer-test-0001')
      .send({ accountNumber: receiver.accountNumber, amount: 5_000, narration: 'Rent' });

    expect(res.status).toBe(201);
    expect(res.body.data.fee).toBe(25);
    expect(await walletBalance(sender.user.walletId)).toBe(14_975);
    expect(await walletBalance(receiver.user.walletId)).toBe(5_000);

    const entries = await db('ledger_entries').where({ reference: res.body.data.reference });
    expect(entries).toHaveLength(3);
  });

  it('replays the stored response when the same Idempotency-Key is retried', async () => {
    const sender = await createUserWithWallet(20_000);
    const receiver = await createUserWithWallet(0);
    const send = () =>
      request(app)
        .post('/wallet/transfers')
        .set('Authorization', `Bearer ${sender.token}`)
        .set('Idempotency-Key', 'transfer-test-0002')
        .send({ accountNumber: receiver.accountNumber, amount: 1_000 });

    const first = await send();
    const second = await send();

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.body.data.reference).toBe(first.body.data.reference);
    expect(await walletBalance(sender.user.walletId)).toBe(18_990);
  });

  it('rejects transfers above the available balance', async () => {
    const sender = await createUserWithWallet(1_000);
    const receiver = await createUserWithWallet(0);

    const res = await request(app)
      .post('/wallet/transfers')
      .set('Authorization', `Bearer ${sender.token}`)
      .set('Idempotency-Key', 'transfer-test-0003')
      .send({ accountNumber: receiver.accountNumber, amount: 1_000 });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('INSUFFICIENT_FUNDS');
    expect(await walletBalance(sender.user.walletId)).toBe(1_000);
  });

  it('requires an Idempotency-Key header', async () => {
    const sender = await createUserWithWallet(5_000);
    const receiver = await createUserWithWallet(0);

    const res = await request(app)
      .post('/wallet/transfers')
      .set('Authorization', `Bearer ${sender.token}`)
      .send({ accountNumber: receiver.accountNumber, amount: 1_000 });

    expect(res.status).toBe(422);
  });
});
