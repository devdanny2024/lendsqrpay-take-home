'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/atoms/button';
import { Input } from '@/components/atoms/input';
import { Spinner } from '@/components/atoms/spinner';
import { FormField } from '@/components/molecules/form-field';
import { useSignIn } from '@/hooks/use-session';

const schema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});

type Values = z.infer<typeof schema>;

export function LoginForm() {
  const signIn = useSignIn('login');
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const { errors } = form.formState;

  return (
    <form method="post" className="grid gap-5" onSubmit={form.handleSubmit((values) => signIn.mutate(values))} noValidate>
      <FormField id="email" label="Email" error={errors.email?.message}>
        <Input type="email" autoComplete="email" placeholder="you@example.com" {...form.register('email')} />
      </FormField>
      <FormField id="password" label="Password" error={errors.password?.message}>
        <Input type="password" autoComplete="current-password" {...form.register('password')} />
      </FormField>
      {signIn.error ? (
        <p role="alert" className="text-sm text-destructive">
          {signIn.error.message}
        </p>
      ) : null}
      <Button type="submit" size="lg" disabled={!ready || signIn.isPending} className="mt-1">
        {signIn.isPending ? <Spinner /> : null}
        Sign in
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        New to LendsqrPay?{' '}
        <Link href="/signup" className="font-medium text-foreground underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </form>
  );
}
