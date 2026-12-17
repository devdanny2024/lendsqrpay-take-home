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
  firstName: z.string().trim().min(1, 'Required'),
  lastName: z.string().trim().min(1, 'Required'),
  email: z.string().email('Enter a valid email address'),
  phone: z.string().regex(/^0[789][01]\d{8}$/, 'Enter an 11-digit Nigerian mobile number'),
  password: z.string().min(8, 'Use at least 8 characters'),
});

type Values = z.infer<typeof schema>;

export function SignupForm() {
  const signUp = useSignIn('signup');
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { firstName: '', lastName: '', email: '', phone: '', password: '' },
  });
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const { errors } = form.formState;

  return (
    <form method="post" className="grid gap-5" onSubmit={form.handleSubmit((values) => signUp.mutate(values))} noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField id="firstName" label="First name" error={errors.firstName?.message}>
          <Input autoComplete="given-name" {...form.register('firstName')} />
        </FormField>
        <FormField id="lastName" label="Last name" error={errors.lastName?.message}>
          <Input autoComplete="family-name" {...form.register('lastName')} />
        </FormField>
      </div>
      <FormField id="email" label="Email" error={errors.email?.message}>
        <Input type="email" autoComplete="email" {...form.register('email')} />
      </FormField>
      <FormField id="phone" label="Phone number" error={errors.phone?.message}>
        <Input inputMode="tel" autoComplete="tel" placeholder="08012345678" {...form.register('phone')} />
      </FormField>
      <FormField id="password" label="Password" error={errors.password?.message} hint="At least 8 characters">
        <Input type="password" autoComplete="new-password" {...form.register('password')} />
      </FormField>
      {signUp.error ? (
        <p role="alert" className="text-sm text-destructive">
          {signUp.error.message}
        </p>
      ) : null}
      <Button type="submit" size="lg" disabled={!ready || signUp.isPending} className="mt-1">
        {signUp.isPending ? <Spinner /> : null}
        Create account
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link href="/login" className="font-medium text-foreground underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
