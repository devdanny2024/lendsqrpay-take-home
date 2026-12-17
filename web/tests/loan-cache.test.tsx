import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useLoan, useRepayLoan } from '@/hooks/use-loans';
import { api } from '@/lib/api-client';

vi.mock('@/lib/api-client', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

function setup() {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) =>
    <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}

it('never shows loan 1 while loan 2 loads', async () => {
  const { wrapper } = setup();
  vi.mocked(api.get).mockResolvedValueOnce({ data: { id: 1 } }).mockReturnValueOnce(new Promise(() => {}));
  const { result, rerender } = renderHook(useLoan, { wrapper, initialProps: 1 });
  await waitFor(() => expect(result.current.data?.id).toBe(1));
  rerender(2);
  expect(result.current.data).toBeUndefined();
});

it('replaces the paid loan and expires wallet, list and transaction pages', async () => {
  const { wrapper, client } = setup();
  const keys = [['wallet'], ['loans'], ['transactions', 2, 10]];
  keys.forEach(key => client.setQueryData(key, {}));
  vi.mocked(api.post).mockResolvedValueOnce({ data: { loan: { id: 1, outstanding: 300 } } });
  const { result } = renderHook(() => useRepayLoan(1), { wrapper });
  await act(async () => { await result.current.mutateAsync(900); });
  for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  expect(client.getQueryData(['loan', 1])).toEqual({ id: 1, outstanding: 300 });
});
