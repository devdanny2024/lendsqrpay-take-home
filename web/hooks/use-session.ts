'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { ApiError } from '@/lib/api-client';
import type { ApiErrorBody, SessionUser } from '@/lib/types';

async function sessionRequest<T>(method: 'GET' | 'POST' | 'DELETE', body?: unknown): Promise<T> {
  const response = await fetch('/api/session', {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 204) {
    return undefined as T;
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = (payload as ApiErrorBody | null)?.error;
    throw new ApiError(response.status, error?.code ?? 'UNKNOWN', error?.message ?? 'Something went wrong', error?.details);
  }
  return (payload as { data: T }).data;
}

export function useSession() {
  return useQuery({
    queryKey: ['session'],
    queryFn: () => sessionRequest<SessionUser>('GET'),
    staleTime: Infinity,
  });
}

export interface LoginValues {
  email: string;
  password: string;
}

export interface SignupValues extends LoginValues {
  firstName: string;
  lastName: string;
  phone: string;
}

export function useSignIn(mode: 'login' | 'signup') {
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: (values: LoginValues | SignupValues) => sessionRequest<SessionUser>('POST', { mode, ...values }),
    onSuccess: (user) => {
      queryClient.clear();
      queryClient.setQueryData(['session'], user);
      const next = new URLSearchParams(window.location.search).get('next');
      router.replace(next && next.startsWith('/') ? next : '/');
    },
  });
}

export function useSignOut() {
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: () => sessionRequest<void>('DELETE'),
    onSuccess: () => {
      queryClient.clear();
      router.replace('/login');
    },
  });
}
