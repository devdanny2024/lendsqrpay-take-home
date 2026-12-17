'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Bell, CalendarClock } from 'lucide-react';
import { Button } from '@/components/atoms/button';
import { api, ApiError } from '@/lib/api-client';
import { formatDate, formatNaira } from '@/lib/format';
import type { Attempt, Plan } from '@/lib/types';

const labels = {
  collected: 'Paid in full', partial: 'Partial payment', nothing_collected: 'No funds collected', failed: 'Payment failed',
};
const hour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });
const when = (at: string) => `${formatDate(at)} at ${hour.format(new Date(at))} WAT`;

export function AutoRepay({ loanId, plan, closed = false }: { loanId: number; plan: Plan; closed?: boolean }) {
  const client = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const path = `/loans/${loanId}/auto-repay`;
  const attempts = useQuery({
    queryKey: ['attempts', loanId],
    queryFn: async ({ signal }) => (await api.get<{ data: Attempt[] }>(path + '/attempts', { signal })).data,
    refetchInterval: plan.enabled ? 5000 : false,
  });
  const latest = attempts.data?.[0]?.id;
  useEffect(() => {
    if (latest) {
      for (const key of ['loan', 'loans', 'wallet', 'transactions', 'notifications']) {
        void client.invalidateQueries({ queryKey: [key] });
      }
    }
  }, [client, latest]);

  const save = useMutation({
    mutationFn: (enabled: boolean) => api.put(path, { enabled }),
    onSuccess: async () => {
      setConfirm(false);
      await client.invalidateQueries({ queryKey: ['loan', loanId] });
    },
  });
  const next = plan.nextAttempt;
  return (
    <section aria-label="Auto-repay" className="grid gap-4 rounded-2xl border p-6">
      <div className="flex items-center justify-between gap-4">
        <h2 className="flex items-center gap-2 font-semibold"><CalendarClock size={18} /> Auto-repay</h2>
        {!closed && <Button role="switch" aria-label="Auto-repay" aria-checked={plan.enabled}
          size="sm" variant={plan.enabled ? 'brand' : 'secondary'} disabled={save.isPending}
          onClick={() => setConfirm(!confirm)}>{plan.enabled ? 'On' : 'Off'}</Button>}
      </div>
      {!closed && (
        <div className="grid gap-2 text-sm">
          {confirm && <strong>Turn Auto-repay {plan.enabled ? 'off' : 'on'}?</strong>}
          {next && <p>{plan.enabled ? 'Next debit' : 'First debit if enabled'} · {when(next.at)} · {formatNaira(next.amount)}</p>}
          <p className="text-muted-foreground">
            {confirm && plan.enabled ? 'This stops future debits. A payment already in progress will finish.'
              : 'If your balance is low, we take what’s available and retry at 14:00 and 20:00 on the due date, then daily at 08:00. Late fees can change the amount.'}
          </p>
          {confirm && <div className="flex gap-2">
            <Button size="sm" variant="brand" disabled={save.isPending} onClick={() => save.mutate(!plan.enabled)}>
              {save.isPending ? 'Saving…' : 'Confirm'}
            </Button>
            <Button size="sm" variant="ghost" disabled={save.isPending} onClick={() => setConfirm(false)}>Cancel</Button>
          </div>}
          {save.isError && <p role="alert">Could not save this change. Please try again.</p>}
        </div>
      )}
      <div className="border-t pt-4 text-sm" aria-live="polite">
        <h3 className="mb-2 font-medium">Collection history</h3>
        {attempts.isPending ? <p>Loading attempts…</p> : attempts.isError ? (
          <p role="alert">Could not load attempts. <button className="underline" onClick={() => attempts.refetch()}>Try again</button></p>
        ) : attempts.data.length === 0 ? <p className="text-muted-foreground">No attempts yet.</p> : (
          <ol className="divide-y">
            {attempts.data.map(row => <li key={row.id} className="grid gap-1 py-3 sm:grid-cols-2">
              <strong>{labels[row.result]}</strong>
              <time dateTime={row.scheduledAt} className="text-muted-foreground sm:text-right">{when(row.scheduledAt)}</time>
              <p>{formatNaira(row.amountCollected)} of {formatNaira(row.amountAttempted)}</p>
              <p className="text-muted-foreground sm:text-right">{row.reason}</p>
            </li>)}
          </ol>
        )}
      </div>
    </section>
  );
}

export function Notifications() {
  const notices = useQuery({
    queryKey: ['notifications'],
    queryFn: async () => {
      try {
        return (await api.get<{ data: Attempt[] }>('/notifications')).data;
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
    refetchInterval: query => query.state.data === null ? false : 15000,
  });
  if (!notices.data?.length) return null;
  return <details className="rounded-2xl border p-5 text-sm">
    <summary className="cursor-pointer font-semibold"><Bell className="mr-2 inline" size={16} />
      Auto-repay notifications ({notices.data.length})</summary>
    <ul className="mt-3 max-h-64 divide-y overflow-auto">
      {notices.data.map(row => <li key={row.id} className="py-3">
        <a className="underline" href={`/loans/${row.loanId}`}>Loan #{row.loanId}</a> · {when(row.scheduledAt)}
        <p>{row.reason} · {formatNaira(row.amountCollected)} of {formatNaira(row.amountAttempted)}</p>
      </li>)}
    </ul>
  </details>;
}
