"use client";

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { JmapWebmailClient } from '@/components/webmail/webmail-client';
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
      <div className="h-screen w-full flex items-center justify-center bg-white px-6 select-none">
        <img
          src="/logo-4k.png"
          alt="RevletMail"
          className="h-20 sm:h-24 w-auto max-w-[82vw] object-contain select-none"
        />
      </div>
    );
  }

  return <JmapWebmailClient />;
}
