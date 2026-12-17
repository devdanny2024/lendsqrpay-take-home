import { Money } from '@/components/atoms/money';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/atoms/table';
import { InstalmentStatusBadge } from '@/components/molecules/status-badge';
import { formatDate } from '@/lib/format';
import type { Instalment } from '@/lib/types';

export function RepaymentSchedule({ schedule }: { schedule: Instalment[] }) {
  return (
    <section className="min-w-0 rounded-2xl border">
      <h2 className="px-6 pt-5 pb-2 text-base font-semibold">Repayment schedule</h2>
      <ol className="divide-y px-6 pb-2 sm:hidden">
        {schedule.map(row => (
          <li key={row.number} className="grid gap-2 py-4 text-sm">
            <div className="flex items-center justify-between gap-2">
              <time dateTime={row.dueDate}>{formatDate(row.dueDate)}</time>
              <InstalmentStatusBadge instalment={row} />
            </div>
            <p><Money amount={row.amountPaid} /> of <Money amount={row.amount} /> paid</p>
            {!!row.lateFee && <p className="text-xs text-muted-foreground">
              Includes <Money amount={row.lateFee} /> late fee
            </p>}
          </li>
        ))}
      </ol>
      <div className="hidden px-3 pb-3 sm:block">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>#</TableHead>
              <TableHead>Due date</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="text-right">Paid</TableHead>
              <TableHead className="text-right">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {schedule.map((instalment) => (
              <TableRow key={instalment.number}>
                <TableCell className="text-muted-foreground">{instalment.number}</TableCell>
                <TableCell>{formatDate(instalment.dueDate)}</TableCell>
                <TableCell className="text-right">
                  <Money amount={instalment.amount} />
                  {!!instalment.lateFee && <p className="text-xs text-muted-foreground">
                    Includes <Money amount={instalment.lateFee} /> late fee
                  </p>}
                </TableCell>
                <TableCell className="text-right text-muted-foreground">
                  <Money amount={instalment.amountPaid} />
                </TableCell>
                <TableCell className="text-right">
                  <span className="inline-flex justify-end">
                    <InstalmentStatusBadge instalment={instalment} />
                  </span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
