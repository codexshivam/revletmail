import type { Metadata } from 'next';
import { SITE_NAME } from '@/lib/seo';

export const metadata: Metadata = { title: { absolute: `Compose Draft | ${SITE_NAME}` } };

export default function MailComposeDraftPage() {
  // Rendered by the persistent MailRouteLayout shell which opens the persisted draft by ID
  return null;
}
