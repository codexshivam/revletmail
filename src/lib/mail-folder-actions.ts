import { callStalwartJmap } from '@/lib/mail-server-client';
import type { JmapFolderRole } from '@/types/schema';

const folderDefinitions = {
  inbox: { names: ['inbox'], role: 'inbox', name: 'Inbox' },
  sent: { names: ['sent', 'sent items', 'sent mail'], role: 'sent', name: 'Sent' },
  drafts: { names: ['drafts', 'draft'], role: 'drafts', name: 'Drafts' },
  archive: { names: ['archive', 'archives'], role: 'archive', name: 'Archive' },
  spam: { names: ['junk', 'spam', 'junk email', 'junk e-mail'], role: 'junk', name: 'Junk' },
  trash: { names: ['trash', 'deleted', 'deleted items', 'deleted messages', 'bin'], role: 'trash', name: 'Trash' },
  snoozed: { names: ['snoozed'], role: null, name: 'Snoozed' },
};

type PhysicalFolder = keyof typeof folderDefinitions;
type Mailbox = { id: string; name?: string; role?: string | null; parentId?: string | null };
type StoredMessage = { id: string; keywords: Record<string, boolean>; mailboxIds: Record<string, boolean> };
type MethodResponse = [string, Record<string, any>, string];
const snoozePrefix = 'revlet-snooze-';

export function mailboxRole(mailbox: Mailbox): PhysicalFolder | undefined {
  const role = mailbox.role?.toLowerCase();
  if (role === 'junk' || role === 'spam') return 'spam';
  if (role && Object.hasOwn(folderDefinitions, role)) return role as PhysicalFolder;
  if (role || mailbox.parentId) return undefined;
  const name = mailbox.name?.trim().toLowerCase() || '';
  return (Object.keys(folderDefinitions) as PhysicalFolder[]).find((folder) => folderDefinitions[folder].names.includes(name));
}

export function isPhysicalFolder(folder: string): folder is PhysicalFolder {
  return Object.hasOwn(folderDefinitions, folder);
}

export function snoozeDate(keywords: StoredMessage['keywords'] | undefined) {
  for (const key of Object.keys(keywords || {})) {
    if (!keywords?.[key] || !key.startsWith(snoozePrefix)) continue;
    const value = Number(key.slice(snoozePrefix.length));
    if (Number.isSafeInteger(value) && value > 0 && value <= 8.64e15) return new Date(value).toISOString();
  }
  return null;
}

function getMailbox(mailboxes: Mailbox[], folder: PhysicalFolder) {
  const assigned = mailboxes.filter((item) => item.role && mailboxRole(item) === folder);
  const matching = assigned.length ? assigned : mailboxes.filter((item) => mailboxRole(item) === folder);
  if (matching.length > 1) throw new Error('Destination folder is ambiguous');
  return matching[0];
}

async function inspectMessages(accountId: string, ids: string[]) {
  const response = await callStalwartJmap([
    ['Mailbox/get', { accountId, properties: ['id', 'role', 'name', 'parentId'] }, 'folders'],
    ['Email/get', { accountId, ids, properties: ['id', 'keywords', 'mailboxIds'] }, 'messages'],
  ]);
  const methods: MethodResponse[] = response.methodResponses || [];
  const folders = methods.find(([name, , tag]) => name === 'Mailbox/get' && tag === 'folders')?.[1];
  const data = methods.find(([name, , tag]) => name === 'Email/get' && tag === 'messages')?.[1];
  if (folders?.accountId !== accountId || data?.accountId !== accountId
    || !Array.isArray(folders.list) || !Array.isArray(data.list) || typeof data.state !== 'string' || !data.state) {
    throw new Error('Mailbox state unavailable');
  }
  const requested = new Set(ids);
  const messages = (data.list as StoredMessage[]).filter((message) => requested.has(message.id));
  return { mailboxes: folders.list as Mailbox[], messages, state: data.state as string };
}

async function provisionMailbox(accountId: string, folder: PhysicalFolder) {
  if (!['archive', 'spam', 'trash', 'snoozed'].includes(folder)) return null;
  const { name, role } = folderDefinitions[folder];
  const result = await callStalwartJmap([['Mailbox/set', { accountId, create: { folder: { name, role } } }, 'create']]);
  const created = result.methodResponses?.find(([method, , tag]: MethodResponse) => method === 'Mailbox/set' && tag === 'create')?.[1];
  const id = created?.created?.folder?.id;
  if (created?.accountId === accountId && typeof id === 'string' && id) return { id, name, role };
  const lookup = await callStalwartJmap([['Mailbox/get', { accountId, properties: ['id', 'role', 'name', 'parentId'] }, 'folders']]);
  const folders = lookup.methodResponses?.find(([method, , tag]: MethodResponse) => method === 'Mailbox/get' && tag === 'folders')?.[1];
  if (folders?.accountId !== accountId || !Array.isArray(folders.list)) throw new Error('Destination folder could not be verified');
  return getMailbox(folders.list, folder);
}

export async function moveMailMessages(opts: {
  accountId: string;
  ids: string[];
  folder: Exclude<JmapFolderRole, 'starred'>;
  until?: number;
  expectedSnooze?: number;
}) {
  const { accountId, ids, folder, until, expectedSnooze } = opts;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { mailboxes, messages, state } = await inspectMessages(accountId, ids);
    const roles = new Map(mailboxes.map((item) => [item.id, mailboxRole(item)]));
    const selected = messages.filter((message) => expectedSnooze === undefined
      || (message.keywords?.[`${snoozePrefix}${expectedSnooze}`]
        && Object.entries(message.mailboxIds || {}).some(([id, present]) => present === true && roles.get(id) === 'snoozed')));
    if (!selected.length) return { updated: [], targeted: 0 };
    const target = getMailbox(mailboxes, folder) || await provisionMailbox(accountId, folder);
    if (typeof target?.id !== 'string' || !target.id) throw new Error('Destination unavailable');
    const targetId = target.id;
    const update = Object.fromEntries(selected.map((message) => {
      const mailboxIds = Object.entries(message.mailboxIds || {}).filter(([, present]) => present === true).map(([id]) => id);
      const patch: Record<string, unknown> = {
        mailboxIds: Object.fromEntries([
          ...mailboxIds
            .filter((id) => (folder === 'archive' || folder === 'snoozed' || folder === 'inbox')
              && (!roles.get(id) || roles.get(id) === 'sent'))
            .map((id) => [id, true]),
          [targetId, true],
        ]),
      };
      for (const keyword of Object.keys(message.keywords || {})) {
        if (keyword.startsWith(snoozePrefix) && keyword !== `${snoozePrefix}${until}`) patch[`keywords/${keyword}`] = null;
      }
      if (until !== undefined) patch[`keywords/${snoozePrefix}${until}`] = true;
      if (folder === 'spam') {
        patch['keywords/$junk'] = true;
        patch['keywords/$notjunk'] = null;
      } else if (folder !== 'trash' && (message.keywords?.$junk === true || mailboxIds.some((id) => roles.get(id) === 'spam'))) {
        patch['keywords/$junk'] = null;
        patch['keywords/$notjunk'] = true;
      }
      return [message.id, patch];
    }));
    const result = await callStalwartJmap([['Email/set', { accountId, ifInState: state, update }, 'move']]);
    const response = result.methodResponses?.find(([, , tag]: MethodResponse) => tag === 'move');
    if (response?.[0] === 'error' && response[1].type === 'stateMismatch') continue;
    if (response?.[0] !== 'Email/set' || response[1].accountId !== accountId) throw new Error('Mailbox update failed');
    const updated = response[1].updated || {};
    return { updated: selected.map(({ id }) => id).filter((id) => Object.hasOwn(updated, id)), targeted: selected.length };
  }
  throw new Error('Mailbox changed while updating');
}

export function fetchSnoozeQueue(init?: RequestInit) {
  const baseUrl = (process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me').replace(/\/$/, '');
  const secret = process.env.REVLET_MAIL_INTERNAL_SECRET?.trim();
  if (!secret) throw new Error('Snooze queue unavailable');
  return fetch(`${baseUrl}/api/mail/v1/snoozed`, {
    ...init,
    cache: 'no-store',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(6000),
  });
}

export async function restoreDueSnoozes() {
  const res = await fetchSnoozeQueue();
  if (!res.ok) throw new Error('Could not load due snoozes');
  const data = await res.json();
  type SnoozeJob = { id: string; claimId: string; accountId: string; emailId: string; until: number };
  const batches = new Map<string, SnoozeJob[]>();
  if (!Array.isArray(data.jobs)) throw new Error('Invalid snooze queue response');
  for (const job of data.jobs as SnoozeJob[]) {
    const group = batches.get(job.accountId) || [];
    group.push(job);
    batches.set(job.accountId, group);
  }
  const restore = async (job: SnoozeJob) => {
    if (!job.claimId) throw new Error('Snooze job has no claim.');
    let complete = false;
    try {
      const { updated, targeted } = await moveMailMessages({ accountId: job.accountId, ids: [job.emailId], folder: 'inbox', expectedSnooze: job.until });
      complete = updated.length === targeted;
    } catch (error) {
      console.error('[restore snoozed message]', error);
    }
    const saved = await fetchSnoozeQueue({ method: 'PATCH', body: JSON.stringify({ id: job.id, claimId: job.claimId, complete }) });
    if (!saved.ok) throw new Error('Could not update snooze queue');
  };
  const results = await Promise.all([...batches.values()].map(async (jobs) => {
    let failed = false;
    for (const job of jobs) {
      try {
        await restore(job);
      } catch (error) {
        failed = true;
        console.error('[acknowledge snoozed message]', error);
      }
    }
    return failed;
  }));
  if (results.some(Boolean)) throw new Error('Could not acknowledge all snooze jobs');
}
