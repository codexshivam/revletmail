"use client";

import React from 'react';
import { useRouter } from 'next/navigation';
import { JmapWebmailClient } from '@/components/webmail/jmap-webmail-client';

export default function WebmailRoutePage() {
  const router = useRouter();
  return <JmapWebmailClient onSwitchToAdmin={() => router.push('/admin')} />;
}
