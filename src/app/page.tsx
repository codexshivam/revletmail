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

  if (isAuthLoading || !currentUser) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-white select-none">
        <h1 className="text-[30px] font-bold text-zinc-950 tracking-tight font-headline">
          RevletMail
        </h1>
      </div>
    );
  }

  return <JmapWebmailClient />;
}
