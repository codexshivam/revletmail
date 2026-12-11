"use client";

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { RevletMailProvider, useRevletMail } from '@/context/revlet-mail-context';
import { JmapWebmailClient } from '@/components/webmail/webmail-client';

function EmptyInboxShell() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading RevletMail"
      className="min-h-screen h-[100dvh] w-full flex items-center justify-center bg-card px-6 select-none"
    >
      <div className="inline-flex items-center gap-3.5 sm:gap-4 motion-safe:animate-pulse">
        <img
          src="/brand/revletmail-mark.svg"
          alt=""
          className="h-14 w-14 sm:h-16 sm:w-16 shrink-0 select-none"
        />
        <span className="font-headline text-4xl sm:text-5xl font-bold tracking-tight text-foreground">
          Revlet<span className="font-medium text-muted-foreground">Mail</span>
        </span>
      </div>
    </div>
  );
}

function AuthenticatedMailGate({ children }: { children?: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { currentUser, isAuthLoading, authUnavailable, retrySession, sessionEndReason } = useRevletMail();
  const [isOffline, setIsOffline] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsOffline(!navigator.onLine);
    const onOnline = () => {
      setIsOffline(false);
      void retrySession();
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [retrySession]);

  useEffect(() => {
    if (!isAuthLoading && !isOffline && !authUnavailable && (!currentUser || currentUser.mfaPending)) {
      const qs = searchParams?.toString();
      const returnPath = pathname && pathname.startsWith('/') ? `${pathname}${qs ? `?${qs}` : ''}` : '/mail/inbox';
      const target = currentUser?.mfaPending
        ? `/login?mfa=1&next=${encodeURIComponent(returnPath)}`
        : `/login?next=${encodeURIComponent(returnPath)}${sessionEndReason ? `&sessionEnded=${sessionEndReason}` : ''}`;
      router.replace(target);
    }
  }, [currentUser, isAuthLoading, isOffline, authUnavailable, router, pathname, searchParams, sessionEndReason]);

  if (!currentUser && (isOffline || authUnavailable) && !isAuthLoading) {
    return (
      <main className="grid min-h-screen place-items-center bg-card p-6">
        <div className="space-y-4 text-center">
          <p role="status">{isOffline ? 'You are offline.' : 'RevletMail could not verify your session.'}</p>
          <button
            type="button"
            className="rounded border border-border px-4 py-2"
            disabled={isOffline || isRetrying}
            onClick={() => {
              setIsRetrying(true);
              void retrySession().finally(() => setIsRetrying(false));
            }}
          >
            {isRetrying ? 'Checking session…' : 'Retry'}
          </button>
        </div>
      </main>
    );
  }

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
