import request from 'supertest';
import { vi } from 'vitest';
import { createApp } from '../../src/app';
import { db } from '../../src/db/knex';
import { processFundingEvent } from '../../src/modules/webhooks/funding.service';
import { clock } from '../../src/lib/clock';
import { markOverdueLoans } from '../../src/jobs/mark-overdue-loans';
import { closeConnections, createUserWithWallet, resetDatabase, walletBalance } from '../helpers/factories';

vi.mock('../../src/integrations/adjutor/karma.client', () => ({
  checkKarma: vi.fn(async (identity: string) => ({
    identity,
    blacklisted: false,
    reason: null,
    checkedAt: new Date().toISOString(),
  })),
}));

const app = createApp();

describe('loans', () => {
  beforeEach(resetDatabase);
  afterAll(closeConnections);

  it('disburses only once when approvals queue behind a busy wallet', async () => {
    const { token, user } = await createUserWithWallet();
    const blocker = await db.transaction();
    await blocker('wallets').where({ id: user.walletId }).forUpdate();
    const pending = Array.from({ length: 4 }, () => request(app).post('/loans')
      .set('Authorization', `Bearer ${token}`).send({ principal: 20000, tenureMonths: 2 }).then(r => r.status));
    await new Promise(resolve => setTimeout(resolve, 200));
    await blocker.rollback();
    expect((await Promise.all(pending)).sort()).toEqual([201, 409, 409, 409]);
    expect(await walletBalance(user.walletId)).toBe(20000);
    expect(await db('ledger_entries')).toHaveLength(1);
  });

  it('checks the registered phone as well as the email before lending', async () => {
    const { checkKarma } = await import('../../src/integrations/adjutor/karma.client');
    const borrower = await createUserWithWallet();
    const { phone } = await db('users').where({ id: borrower.user.id }).first();
    vi.mocked(checkKarma).mockResolvedValueOnce({
      identity: borrower.user.email, blacklisted: false, checkedAt: new Date().toISOString(), reason: null,
    }).mockResolvedValueOnce({
      identity: phone, blacklisted: true, checkedAt: new Date().toISOString(), reason: 'default',
    });
    const res = await request(app).post('/loans').set('Authorization', `Bearer ${borrower.token}`)
      .send({ principal: 20000, tenureMonths: 1 });
    vi.mocked(checkKarma).mockReset();
    expect(res.status).toBe(403);
    expect(await db('loans')).toHaveLength(0);
  });

  it('disburses an approved loan into the wallet', async () => {
    const borrower = await createUserWithWallet(0);

    const res = await request(app)
      .post('/loans')
      .set('Authorization', `Bearer ${borrower.token}`)
      .send({ principal: 60_000, tenureMonths: 3 });

    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ principal: 60_000, totalRepayable: 69_000, status: 'active' });
    expect(res.body.data.schedule).toHaveLength(3);
    expect(await walletBalance(borrower.user.walletId)).toBe(60_000);
  });

  it('does not allow a second loan while one is open', async () => {
    const borrower = await createUserWithWallet(0);
    const apply = () =>
      request(app)
        .post('/loans')
        .set('Authorization', `Bearer ${borrower.token}`)
        .send({ principal: 30_000, tenureMonths: 2 });

    expect((await apply()).status).toBe(201);
    const second = await apply();

    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('ACTIVE_LOAN_EXISTS');
  });

  it('applies a repayment to the schedule', async () => {
    const borrower = await createUserWithWallet(0);
    const loan = await request(app)
      .post('/loans')
      .set('Authorization', `Bearer ${borrower.token}`)
      .send({ principal: 60_000, tenureMonths: 3 });

    const res = await request(app)
      .post(`/loans/${loan.body.data.id}/repayments`)
      .set('Authorization', `Bearer ${borrower.token}`)
      .send({ amount: 23_000 });

    expect(res.status).toBe(201);
    expect(res.body.data.loan.amountPaid).toBe(23_000);
    expect(res.body.data.loan.outstanding).toBe(46_000);
    expect(res.body.data.loan.schedule[0].status).toBe('paid');
    expect(await walletBalance(borrower.user.walletId)).toBe(37_000);
  });

  it('hides loans that belong to someone else', async () => {
    const owner = await createUserWithWallet(0);
    const stranger = await createUserWithWallet(0);
    const loan = await request(app)
      .post('/loans')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ principal: 20_000, tenureMonths: 1 });

    const res = await request(app).get(`/loans/${loan.body.data.id}`).set('Authorization', `Bearer ${stranger.token}`);
    expect(res.status).toBe(404);
  });

  it('gives a borrower the entire Lagos due date before the sweep', async () => {
    const { token } = await createUserWithWallet();
    try {
      clock.freeze(new Date('2024-12-31T23:30Z'));
      const loan = await request(app).post('/loans').set('Authorization', `Bearer ${token}`)
        .send({ principal: 20000, tenureMonths: 1 });
      expect(loan.body.data.nextDueDate).toBe('2025-02-01');
      clock.freeze(new Date('2025-02-01T22:59:59.999Z'));
      expect(await markOverdueLoans()).toBe(0);
      clock.freeze(new Date('2025-02-01T23:00:00Z'));
      expect(await markOverdueLoans()).toBe(1);
    } finally {
      clock.unfreeze();
    }
  });

  it('can repay while a salary lands without losing a credit', async () => {
    const { token, user, accountNumber } = await createUserWithWallet();
    const loan = await request(app).post('/loans').set('Authorization', `Bearer ${token}`)
      .send({ principal: 30000, tenureMonths: 2 });
    const id = loan.body.data.id;
    const [repayment] = await Promise.all([
      request(app).post(`/loans/${id}/repayments`).set('Authorization', `Bearer ${token}`).send({ amount: 500 }),
      processFundingEvent({ event: 'collection.successful', data: {
        accountNumber, reference: 'SALARY-1', amount: 5000, currency: 'NGN', paidAt: clock.now().toISOString(),
      } }),
    ]);
    expect(repayment.status).toBe(201);
    expect(await walletBalance(user.walletId)).toBe(34500);
    expect(await db('repayments')).toHaveLength(1);
  });

  it('locks the wallet before the loan just like a salary credit', async () => {
    const { token } = await createUserWithWallet();
    const loan = await request(app).post('/loans').set('Authorization', `Bearer ${token}`)
      .send({ principal: 30000, tenureMonths: 2 });
    const locked: string[] = [];
    const observe = ({ sql }: { sql: string }) => {
      if (/for update/i.test(sql)) locked.push(sql);
    };
    db.on('query', observe);
    try {
      await request(app).post(`/loans/${loan.body.data.id}/repayments`)
        .set('Authorization', `Bearer ${token}`).send({ amount: 1000 }).expect(201);
      expect(locked[0]).toContain('wallets');
      expect(locked[1]).toContain('loans');
    } finally {
      db.off('query', observe);
    }
  });

  it('marks loans overdue after their due date', async () => {
    const borrower = await createUserWithWallet(0);
    const loan = await request(app)
      .post('/loans')
      .set('Authorization', `Bearer ${borrower.token}`)
      .send({ principal: 20_000, tenureMonths: 1 });
    const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
    await db('loans').where({ id: loan.body.data.id }).update({ next_due_date: threeDaysAgo });

    await markOverdueLoans();

    const row = await db('loans').where({ id: loan.body.data.id }).first();
    expect(row.status).toBe('overdue');
  });

  it('leaves loans that are not yet due alone', async () => {
    const borrower = await createUserWithWallet(0);
    await request(app)
      .post('/loans')
      .set('Authorization', `Bearer ${borrower.token}`)
      .send({ principal: 20_000, tenureMonths: 1 });

    expect(await markOverdueLoans()).toBe(0);
  });
});
