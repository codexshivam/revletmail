"use client";

import React, { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { RevletMailProvider, useRevletMail } from '@/context/revlet-mail-context';
import { getMailSessionView } from '@/lib/browser-session-check';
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
  const { currentUser, isAuthLoading, authCheckUnavailable, authCheckNeedsMfa, retrySessionCheck } = useRevletMail();
  const [isOffline, setIsOffline] = useState(false);
  const view = getMailSessionView({
    loading: isAuthLoading,
    hasUser: !!currentUser,
    userMfaPending: !!currentUser?.mfaPending,
    unavailable: authCheckUnavailable,
    mfaRequired: authCheckNeedsMfa,
  });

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
    if (view === 'login' || view === 'mfa') {
      const qs = searchParams?.toString();
      const returnPath = pathname && pathname.startsWith('/') ? `${pathname}${qs ? `?${qs}` : ''}` : '/mail/inbox';
      const target = view === 'mfa'
        ? `/login?mfa=1&next=${encodeURIComponent(returnPath)}`
        : `/login?next=${encodeURIComponent(returnPath)}`;
      router.replace(target);
    }
  }, [view, router, pathname, searchParams]);

  if (view === 'retry') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-card px-6 text-center">
        <p role="status" className="text-sm text-muted-foreground">
          {isOffline ? 'You are offline. Reconnect to check your session.' : 'Mail sign-in is temporarily unavailable.'}
        </p>
        <button
          type="button"
          className="rounded-md border border-border px-4 py-2 text-sm font-medium disabled:opacity-50"
          disabled={isOffline}
          onClick={() => void retrySessionCheck()}
        >
          Try again
        </button>
      </div>
    );
  }

  if (view !== 'mailbox') {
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
