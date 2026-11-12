"use client";

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { JmapWebmailClient } from '@/components/webmail/jmap-webmail-client';
import { useRevletMail } from '@/context/revlet-mail-context';

export default function WebmailRoutePage() {
  const router = useRouter();
  const { currentUser, isAuthLoading } = useRevletMail();

  useEffect(() => {
    if (!isAuthLoading) {
      if (!currentUser) {
        router.replace('/login');
      } else {
        router.replace('/');
      }
    }
  }, [currentUser, isAuthLoading, router]);

  if (isAuthLoading || !currentUser) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-slate-50 gap-3">
        <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
        <p className="text-xs text-slate-500 font-medium">Opening Revlet Mail...</p>
      </div>
    );
  }

  return <JmapWebmailClient />;
}
