import { clock } from '../../src/lib/clock';
import { checkKarma } from '../../src/integrations/adjutor/karma.client';

const get = vi.hoisted(() => vi.fn());
vi.mock('axios', () => ({
  default: { create: () => ({ get }) },
  isAxiosError: () => true,
}));

afterEach(() => {
  clock.unfreeze();
  get.mockReset();
});

it('checks again after an hour and honors a new blacklist entry', async () => {
  clock.freeze(new Date('2026-04-01T01:00Z'));
  get.mockRejectedValueOnce({ response: { status: 404, data: { data: null } } });
  expect((await checkKarma('one')).blacklisted).toBe(false);
  clock.freeze(new Date('2026-04-01T02:00:01Z'));
  get.mockResolvedValueOnce({ data: { status: 'success', data: { karma_identity: 'one' } } });
  expect((await checkKarma('one')).blacklisted).toBe(true);
});

it('cancels a hung request with time left for signup and fails closed', async () => {
  get.mockImplementationOnce((_, options) => new Promise((_, reject) => {
    options?.signal?.addEventListener('abort', () => reject(new Error('timeout')));
    const timer = setTimeout(() => reject(new Error('too slow')), 4600);
    timer.unref();
  }));
  await expect(checkKarma('two')).rejects.toMatchObject({ status: 503 });
});

it('does not treat malformed success responses as clearance', async () => {
  get.mockResolvedValueOnce({ data: {} });
  await expect(checkKarma('three')).rejects.toMatchObject({ status: 503 });
});
