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
    <div className="h-screen h-[100dvh] w-full flex flex-col bg-[#F8FAFC] text-slate-900 overflow-hidden select-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      {/* Single subtle top progress bar (suppressed under prefers-reduced-motion) */}
      <div className="h-0.5 w-full bg-transparent overflow-hidden shrink-0">
        {showProgress && (
          <div className="h-full w-1/3 bg-zinc-900/70 motion-reduce:hidden animate-[pulse_1.2s_ease-in-out_infinite]" />
        )}
      </div>
      <div className="flex-1 flex min-h-0">
        {/* Static sidebar skeleton */}
        <aside className="hidden lg:flex w-60 shrink-0 flex-col border-r border-slate-200/80 bg-slate-50 px-3 py-4 gap-3">
          <div className="h-8 w-28 rounded-lg bg-slate-200/70" />
          <div className="h-10 w-full rounded-xl bg-zinc-900/10 mt-1" />
          <div className="space-y-2 mt-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="h-8 w-full rounded-lg bg-slate-200/50" />
            ))}
          </div>
        </aside>
        {/* Static main inbox skeleton */}
        <div className="flex-1 flex flex-col min-w-0 bg-white">
          <header className="h-14 sm:h-16 shrink-0 border-b border-zinc-200/80 px-4 flex items-center justify-between gap-4">
            <div className="h-9 w-full max-w-md rounded-xl bg-slate-100" />
            <div className="flex items-center gap-3">
              {showProgress && (
                <span role="status" aria-live="polite" className="text-xs text-slate-500 font-medium">
                  Verifying session…
                </span>
              )}
              <div className="h-8 w-8 rounded-full bg-slate-200 shrink-0" />
            </div>
          </header>
          <div className="flex-1 p-4 space-y-2.5 overflow-hidden">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div
                key={idx}
                className="h-12 w-full rounded-lg border border-slate-100 bg-slate-50/70"
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function AuthenticatedMailGate({ children }: { children?: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { currentUser, isAuthLoading, refreshMailbox } = useRevletMail();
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
      {isOffline && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-0 inset-x-0 z-[120] bg-zinc-900 text-white px-4 py-2 text-xs flex items-center justify-between gap-3 pt-[max(0.5rem,env(safe-area-inset-top))]"
        >
          <span>You are offline. Showing cached messages for your account.</span>
          <button
            type="button"
            onClick={() => void refreshMailbox()}
            className="px-2.5 py-1 rounded bg-white text-zinc-900 font-medium hover:bg-zinc-200 transition-colors"
          >
            Retry
          </button>
        </div>
      )}
      <JmapWebmailClient />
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
