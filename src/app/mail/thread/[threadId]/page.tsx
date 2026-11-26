import type { Metadata } from 'next';
import { SITE_NAME } from '@/lib/seo';

export const metadata: Metadata = { title: { absolute: `Conversation | ${SITE_NAME}` } };

export default function MailThreadPage() {
  // Rendered by the persistent MailRouteLayout shell which reads /mail/thread/[threadId]
  return null;
}
