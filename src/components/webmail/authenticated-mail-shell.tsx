"use client";

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { RevletMailProvider, useRevletMail } from '@/context/revlet-mail-context';
import { JmapWebmailClient } from '@/components/webmail/webmail-client';

function EmptyInboxShell() {
  const [showProgress, setShowProgress] = useState(false);

  // Delay visual progress indicator by 150ms to prevent flicker on warm navigations
  useEffect(() => {
    const t = setTimeout(() => setShowProgress(true), 150);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="flex h-screen h-[100dvh] w-full overflow-hidden bg-white pt-[env(safe-area-inset-top)]">
      <aside aria-hidden="true" className="hidden w-60 shrink-0 border-r border-zinc-200 bg-zinc-50 p-4 lg:block">
        <div className="h-8 w-32 rounded-lg bg-zinc-200" />
        <div className="mt-4 h-9 rounded-lg bg-zinc-200" />
        <div className="mt-6 space-y-3">
          {Array.from({ length: 5 }).map((_, index) => <div key={index} className="h-5 w-3/4 rounded bg-zinc-100" />)}
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex min-h-12 items-center gap-2 border-b border-zinc-200 px-3 md:min-h-14 md:px-5">
          <img src="/brand/revletmail-mark.svg" alt="" className="size-6 lg:hidden" />
          <span className="text-base font-semibold tracking-tight text-zinc-950 lg:hidden">RevletMail</span>
          <div aria-hidden="true" className="hidden h-9 w-full max-w-lg rounded-lg bg-zinc-100 lg:block" />
        </header>
        <div className="flex min-h-12 items-center border-b border-zinc-200 px-3 md:px-5">
          {showProgress && (
            <p role="status" className="flex items-center gap-2 text-sm text-zinc-600">
              <span aria-hidden="true" className="size-3 rounded-full border border-zinc-300 border-t-zinc-800 motion-safe:animate-spin" />
              Opening mail…
            </p>
          )}
        </div>
        <div aria-hidden="true" className="w-full divide-y divide-zinc-200 md:w-[340px] md:border-r md:border-zinc-200 lg:w-[375px]">
          {Array.from({ length: 7 }).map((_, index) => (
            <div key={index} className="flex min-h-[68px] items-center gap-2.5 px-3 py-2 md:px-5 xl:min-h-14">
              <span className="size-8 shrink-0 rounded-lg bg-zinc-100" />
              <div className="space-y-2"><div className="h-3 w-24 rounded bg-zinc-100" /><div className="h-3 w-40 rounded bg-zinc-50" /></div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function AuthenticatedMailGate({ children }: { children?: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { currentUser, isAuthLoading } = useRevletMail();
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsOffline(!navigator.onLine);
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!isAuthLoading && (!currentUser || currentUser.mfaPending)) {
      const qs = searchParams?.toString();
      const returnPath = pathname && pathname.startsWith('/') ? `${pathname}${qs ? `?${qs}` : ''}` : '/mail/inbox';
      const target = currentUser?.mfaPending
        ? `/login?mfa=1&next=${encodeURIComponent(returnPath)}`
        : `/login?next=${encodeURIComponent(returnPath)}`;
      router.replace(target);
    }
  }, [currentUser, isAuthLoading, router, pathname, searchParams]);

  if (isAuthLoading || !currentUser || currentUser.mfaPending) {
    return <EmptyInboxShell />;
  }

  return (
    <>
      <JmapWebmailClient isOffline={isOffline} />
      {children}
    </>
  );
}

export function AuthenticatedMailShell({ children }: { children?: React.ReactNode }) {
  return (
    <RevletMailProvider>
      <React.Suspense fallback={<EmptyInboxShell />}>
        <AuthenticatedMailGate>{children}</AuthenticatedMailGate>
      </React.Suspense>
    </RevletMailProvider>
  );
}
