import { redirect } from 'next/navigation';

export default function WebmailRootRedirectPage() {
  redirect('/mail/inbox');
}
