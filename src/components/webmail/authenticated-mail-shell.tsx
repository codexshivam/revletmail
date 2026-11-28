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
      aria-label="Loading"
      className="min-h-screen h-[100dvh] w-full flex items-center justify-center bg-white px-6 select-none"
    >
      <img
        src="/logo-4k.png"
        alt="RevletMail"
        className="h-20 sm:h-24 w-auto max-w-[82vw] object-contain select-none"
      />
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
