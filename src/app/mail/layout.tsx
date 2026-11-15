import { Metadata } from 'next';
import { buildPageMetadata, PAGE_SEO } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata(PAGE_SEO.inbox);

export default function MailRouteLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
