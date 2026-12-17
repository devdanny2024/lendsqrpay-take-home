import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AutoRepay } from '@/components/organisms/auto-repay';
import { api } from '@/lib/api-client';

vi.mock('@/lib/api-client', () => ({ api: { get: vi.fn(), put: vi.fn() } }));

function show(enabled = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <AutoRepay loanId={42} plan={{ enabled, nextAttempt: { at: '2026-06-01T07:00:00Z', amount: 1234 } }} />
  </QueryClientProvider>);
}

it('confirms the Lagos time and amount before changing consent', async () => {
  vi.mocked(api.get).mockResolvedValue({ data: [] });
  show();
  fireEvent.click(screen.getByRole('switch'));
  expect(screen.getByText(/1 Jun 2026.*08:00.*WAT/)).toHaveTextContent('1,234.00');
  expect(api.put).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
  await waitFor(() => expect(api.put).toHaveBeenCalledWith('/loans/42/auto-repay', { enabled: true }));
  expect(await screen.findByText(/No attempts/)).toBeInTheDocument();
});

it('shows loading, a failed read and the retried timeline', async () => {
  vi.mocked(api.get).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ data: [{
    id: 1, scheduledAt: '2026-06-01T07:00:00Z', amountAttempted: 1250, amountCollected: 400,
    result: 'partial', reason: 'Collected the available balance',
  }] });
  show(true);
  expect(screen.getByText(/Loading attempts/)).toBeInTheDocument();
  fireEvent.click(await screen.findByText('Try again'));
  expect(await screen.findByText('Partial payment')).toBeInTheDocument();
  expect(screen.getByText(/400.00.*1,250.00/)).toBeInTheDocument();
});
