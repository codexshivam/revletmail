import type { Metadata } from 'next';
import { SITE_NAME } from '@/lib/seo';
import { redirect } from 'next/navigation';

const FOLDER_ALIASES: Record<string, string> = {
  inbox: 'inbox',
  starred: 'starred',
  snoozed: 'snoozed',
  scheduled: 'scheduled',
  sent: 'sent',
  drafts: 'drafts',
  draft: 'drafts',
  archive: 'archive',
  archived: 'archive',
  spam: 'spam',
  junk: 'spam',
  trash: 'trash',
  bin: 'trash',
};

type FolderPageProps = { params: Promise<{ folder: string }> };

function canonicalFolder(folder: string): string | undefined {
  const key = folder.trim().toLowerCase();
  return Object.hasOwn(FOLDER_ALIASES, key) ? FOLDER_ALIASES[key] : undefined;
}

export async function generateMetadata({ params }: FolderPageProps): Promise<Metadata> {
  const { folder } = await params;
  const canonical = canonicalFolder(folder);
  const title = canonical ? canonical.charAt(0).toUpperCase() + canonical.slice(1) : 'Folder Unavailable';
  return { title: { absolute: `${title} | ${SITE_NAME}` } };
}

export default async function MailFolderPage({ params }: FolderPageProps) {
  const { folder } = await params;
  const raw = folder;
  const normalized = canonicalFolder(raw);

  // Normalize supported casing/aliases once on the server
  if (normalized && normalized !== raw) {
    redirect(`/mail/${normalized}`);
  }

  // Known canonical folders and unknown folder slugs are handled by the persistent MailRouteLayout shell
  // (unknown folders render an explicit "Folder unavailable" state rather than silently redirecting to Inbox)
  return null;
}
