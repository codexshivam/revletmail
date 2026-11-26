import { redirect } from 'next/navigation';

const FOLDER_ALIASES: Record<string, string> = {
  inbox: 'inbox',
  starred: 'starred',
  snoozed: 'snoozed',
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

export default async function MailFolderPage({
  params,
}: {
  params: Promise<{ folder: string }>;
}) {
  const { folder } = await params;
  const raw = decodeURIComponent(folder || '').trim();
  const normalized = FOLDER_ALIASES[raw.toLowerCase()];

  // Normalize supported casing/aliases once on the server
  if (normalized && normalized !== raw) {
    redirect(`/mail/${normalized}`);
  }

  // Known canonical folders and unknown folder slugs are handled by the persistent MailRouteLayout shell
  // (unknown folders render an explicit "Folder unavailable" state rather than silently redirecting to Inbox)
  return null;
}
