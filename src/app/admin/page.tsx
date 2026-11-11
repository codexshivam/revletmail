"use client";

import React from 'react';
import { useRouter } from 'next/navigation';
import { OrgAdminPortal } from '@/components/admin/org-admin-portal';

export default function AdminRoutePage() {
  const router = useRouter();
  return <OrgAdminPortal onSwitchToWebmail={() => router.push('/mail')} />;
}
