"use client";

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { JmapWebmailClient } from '@/components/webmail/webmail-client';
import { RevletLoadingScreen } from '@/components/webmail/revlet-loading-screen';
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
    return <RevletLoadingScreen />;
  }

  return <JmapWebmailClient />;
}
