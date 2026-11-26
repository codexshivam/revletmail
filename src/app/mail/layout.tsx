import React from 'react';
import { Metadata } from 'next';
import { buildPageMetadata, PAGE_SEO } from '@/lib/seo';
import { AuthenticatedMailShell } from '@/components/webmail/authenticated-mail-shell';

export const metadata: Metadata = buildPageMetadata(PAGE_SEO.inbox);

export default function MailRouteLayout({ children }: { children: React.ReactNode }) {
  return <AuthenticatedMailShell>{children}</AuthenticatedMailShell>;
}
