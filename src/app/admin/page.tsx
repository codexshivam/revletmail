"use client";

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { OrgAdminPortal } from '@/components/admin/org-admin-portal';
import { useRevletMail } from '@/context/revlet-mail-context';

export default function AdminRoutePage() {
  const router = useRouter();
  const { currentUser, isAuthLoading } = useRevletMail();

  useEffect(() => {
    if (!isAuthLoading && currentUser && currentUser.role !== 'ORG_ADMIN') {
      router.replace('/');
    }
  }, [currentUser, isAuthLoading, router]);

  if (isAuthLoading || !currentUser || currentUser.role !== 'ORG_ADMIN') {
    return null;
  }

  return <OrgAdminPortal onSwitchToWebmail={() => router.push('/')} />;
}
