import { redirect } from 'next/navigation';

const VALID_FOLDERS = new Set([
  'inbox',
  'starred',
  'snoozed',
  'sent',
  'drafts',
  'archive',
  'spam',
  'trash',
]);

export default async function MailFolderPage({
  params,
}: {
  params: Promise<{ folder: string }>;
}) {
  const { folder } = await params;
  if (!VALID_FOLDERS.has((folder || '').toLowerCase())) {
    redirect('/mail/inbox');
  }
  // Rendered by the persistent MailRouteLayout shell
  return null;
}
