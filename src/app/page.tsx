"use client";

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { JmapWebmailClient } from '@/components/webmail/jmap-webmail-client';
import { useRevletMail } from '@/context/revlet-mail-context';

export default function RevletMailHomePage() {
  const router = useRouter();
  const { currentUser, isAuthLoading } = useRevletMail();

  useEffect(() => {
    if (!isAuthLoading && !currentUser) {
      router.push('/login');
    }
  }, [currentUser, isAuthLoading, router]);

  if (isAuthLoading) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-slate-50 gap-3">
        <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
        <p className="text-xs text-slate-500 font-medium">Opening Revlet Mail...</p>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-slate-50 gap-3">
        <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
        <p className="text-xs text-slate-500 font-medium">Redirecting to sign in...</p>
      </div>
    );
  }

  return <JmapWebmailClient />;
}
