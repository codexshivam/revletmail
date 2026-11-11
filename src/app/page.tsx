"use client";

import React, { useState } from 'react';
import { JmapWebmailClient } from '@/components/webmail/jmap-webmail-client';
import { OrgAdminPortal } from '@/components/admin/org-admin-portal';

export default function RevletMailHomePage() {
  const [surface, setSurface] = useState<'webmail' | 'admin'>('webmail');

  if (surface === 'admin') {
    return <OrgAdminPortal onSwitchToWebmail={() => setSurface('webmail')} />;
  }

  return <JmapWebmailClient onSwitchToAdmin={() => setSurface('admin')} />;
}
