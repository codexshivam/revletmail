"use client";

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { JmapWebmailClient } from '@/components/webmail/jmap-webmail-client';
import { useRevletMail } from '@/context/revlet-mail-context';

export default function RevletMailHomePage() {
  const router = useRouter();
  const { currentUser, isAuthLoading } = useRevletMail();

  useEffect(() => {
    if (!isAuthLoading && !currentUser) {
      router.replace('/login');
    }
  }, [currentUser, isAuthLoading, router]);

  if (isAuthLoading) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-zinc-50">
        <div className="flex flex-col items-center gap-4 p-8 rounded-2xl bg-white border border-zinc-200/90 shadow-sm max-w-xs text-center animate-in fade-in duration-300">
          <div className="w-11 h-11 rounded-xl bg-zinc-950 text-white flex items-center justify-center font-bold text-lg shadow-xs">
            R
          </div>
          <div className="space-y-1">
            <h1 className="text-base font-bold text-zinc-950 tracking-tight font-headline">Revlet Mail</h1>
            <p className="text-xs text-zinc-500 font-normal">Loading your mailbox...</p>
          </div>
          <div className="w-36 h-1 bg-zinc-100 rounded-full overflow-hidden mt-1">
            <div className="h-full bg-zinc-950 rounded-full animate-pulse w-3/4" />
          </div>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-zinc-50">
        <div className="flex flex-col items-center gap-4 p-8 rounded-2xl bg-white border border-zinc-200/90 shadow-sm max-w-xs text-center">
          <div className="w-11 h-11 rounded-xl bg-zinc-950 text-white flex items-center justify-center font-bold text-lg shadow-xs">
            R
          </div>
          <div className="space-y-1">
            <h1 className="text-base font-bold text-zinc-950 tracking-tight font-headline">Revlet Mail</h1>
            <p className="text-xs text-zinc-500 font-normal">Redirecting to sign in...</p>
          </div>
        </div>
      </div>
    );
  }

  return <JmapWebmailClient />;
}
