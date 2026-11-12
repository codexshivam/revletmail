"use client";

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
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
      <div className="h-screen w-full flex items-center justify-center bg-white select-none">
        <span className="text-[30px] font-semibold text-slate-800 tracking-tight leading-none">
          RevletMail
        </span>
      </div>
    );
  }

  return <JmapWebmailClient />;
}
