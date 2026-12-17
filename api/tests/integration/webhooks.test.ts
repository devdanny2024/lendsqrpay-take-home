import { createHmac } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../../src/app';
import { closeConnections, createUserWithWallet, resetDatabase, walletBalance } from '../helpers/factories';

const app = createApp();

const event = (accountNumber: string, reference: string, amount: number) => ({
  event: 'collection.successful',
  data: {
    reference,
    accountNumber,
    amount,
    currency: 'NGN',
    sender: { name: 'Bola Ade', bank: 'GTBank' },
    paidAt: '2025-06-01T10:00:00.000Z',
  },
});

function signed(body: ReturnType<typeof event>) {
  const raw = JSON.stringify(body);
  const signature = 'sha512=' + createHmac('sha512', 'test-webhook-key').update(raw).digest('hex');
  return request(app).post('/webhooks/funding').type('json').set('X-Provider-Signature', signature).send(raw);
}

describe('POST /webhooks/funding', () => {
  beforeEach(resetDatabase);
  afterAll(closeConnections);

  it('requires a signature over the exact bytes before crediting a wallet', async () => {
    const owner = await createUserWithWallet();
    const raw = JSON.stringify(event(owner.accountNumber, 'COL-100003', 500), null, 2);
    const signature = 'sha512=' + createHmac('sha512', 'test-webhook-key').update(raw).digest('hex');
    const send = (body: string, sig = '') => request(app).post('/webhooks/funding')
      .type('json').set('X-Provider-Signature', sig).send(body);
    await send(raw).expect(401);
    await send(raw + ' ', signature).expect(401);
    expect(await walletBalance(owner.user.walletId)).toBe(0);
    await send(raw, signature).expect(200);
    expect(await walletBalance(owner.user.walletId)).toBe(500);
  });

  it('credits the wallet once per provider reference', async () => {
    const owner = await createUserWithWallet(0);

    const first = await signed(event(owner.accountNumber, 'COL-100001', 15_000));
    const replay = await signed(event(owner.accountNumber, 'COL-100001', 15_000));

    expect(first.body.outcome).toBe('credited');
    expect(replay.body.outcome).toBe('duplicate');
    expect(await walletBalance(owner.user.walletId)).toBe(15_000);
  });

  it('ignores events for unknown accounts', async () => {
    const res = await signed(event('9000000000', 'COL-100002', 1_000));
    expect(res.body.outcome).toBe('unknown_account');
  });
});
