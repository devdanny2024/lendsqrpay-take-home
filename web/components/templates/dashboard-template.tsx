import type { ReactNode } from 'react';
import { Sidebar } from '@/components/organisms/sidebar';

export function DashboardTemplate({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[260px_1fr]">
      <div className="border-b lg:sticky lg:top-0 lg:h-dvh lg:border-r lg:border-b-0">
        <Sidebar />
      </div>
      <main className="mx-auto w-full min-w-0 max-w-5xl px-6 py-10 sm:px-10 lg:py-14">{children}</main>
    </div>
  );
}
