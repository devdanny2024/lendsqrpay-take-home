'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/atoms/button';
import { Input } from '@/components/atoms/input';
import { Money } from '@/components/atoms/money';
import { Spinner } from '@/components/atoms/spinner';
import { FormField } from '@/components/molecules/form-field';
import { useApplyForLoan } from '@/hooks/use-loans';
import { cn } from '@/lib/utils';

const MONTHLY_RATE = 0.05;
const TENURES = [1, 2, 3, 4, 5, 6];

const schema = z.object({
  principal: z.coerce
    .number<string>()
    .min(5_000, 'Minimum loan is ₦5,000')
    .max(500_000, 'Maximum loan is ₦500,000'),
  tenureMonths: z.number().int().min(1).max(6),
});

type FormInput = z.input<typeof schema>;
type FormOutput = z.output<typeof schema>;

export function LoanApplicationForm() {
  const router = useRouter();
  const apply = useApplyForLoan();
  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(schema),
    defaultValues: { principal: '', tenureMonths: 3 },
  });
  const { errors } = form.formState;
  const principal = Number(form.watch('principal')) || 0;
  const tenure = form.watch('tenureMonths');
  const total = principal * (1 + MONTHLY_RATE * tenure);

  const onSubmit = form.handleSubmit((values) =>
    apply.mutate(values, {
      onSuccess: (loan) => {
        toast.success('Loan approved and paid into your wallet');
        router.push(`/loans/${loan.id}`);
      },
      onError: (error) => toast.error(error.message),
    }),
  );

  return (
    <form method="post" onSubmit={onSubmit} noValidate className="grid gap-6 rounded-2xl border p-6">
      <div className="space-y-1">
        <h2 className="text-base font-semibold">Get a loan</h2>
        <p className="text-sm text-muted-foreground">Paid into your wallet instantly. 5% flat interest per month.</p>
      </div>
      <FormField id="principal" label="How much do you need?" error={errors.principal?.message}>
        <Input inputMode="decimal" placeholder="₦5,000 – ₦500,000" {...form.register('principal')} />
      </FormField>
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-[13px] font-medium">Repay over</legend>
        <div className="grid grid-cols-6 gap-2">
          {TENURES.map((months) => (
            <button
              key={months}
              type="button"
              onClick={() => form.setValue('tenureMonths', months)}
              aria-pressed={tenure === months}
              className={cn(
                'h-10 rounded-xl border text-sm font-medium transition-colors',
                tenure === months ? 'border-foreground bg-foreground text-background' : 'hover:bg-muted',
              )}
            >
              {months}m
            </button>
          ))}
        </div>
      </fieldset>
      <dl className="grid gap-2 rounded-xl bg-muted px-4 py-3 text-sm">
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Monthly instalment</dt>
          <dd>
            <Money amount={total / tenure} />
          </dd>
        </div>
        <div className="flex justify-between font-medium">
          <dt>Total to repay</dt>
          <dd>
            <Money amount={total} />
          </dd>
        </div>
      </dl>
      <Button type="submit" size="lg" variant="brand">
        {apply.isPending ? <Spinner /> : null}
        Apply now
      </Button>
    </form>
  );
}
