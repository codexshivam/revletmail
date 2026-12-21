'use client';

/**
 * Account- and tenant-scoped IndexedDB cache for RevletMail messages,
 * plus legacy localStorage cleanup and cross-tab auth invalidation.
 */

const DB_NAME = 'revletmail_cache_v2';
const DB_VERSION = 1;
const STORE_NAME = 'mailbox_snapshots';
const LEGACY_DB_NAME = 'revletmail_cache_v1';
const LEGACY_LOCALSTORAGE_KEY = 'revletmail_platform_state_v1';
const AUTH_CHANNEL_NAME = 'revletmail_auth_sync_v1';
// A BroadcastChannel only excludes its sending object, not other objects in
// this document. Mark messages so our own provider does not sign itself out.
const AUTH_BROADCAST_SENDER = globalThis.crypto?.randomUUID?.() ?? String(Math.random());
const AUTH_CLEAR_STORAGE_PING = 'revletmail_auth_clear_ping';

export interface MailboxSnapshot<T = unknown> {
  accountKey: string;
  orgId: string;
  userId: string;
  mailboxEmail: string;
  folder?: string;
  emails: T[];
  total: number;
  state?: string | null;
  updatedAt: number;
}

export function buildCacheAccountKey(
  orgId: string,
  userId: string,
  mailboxEmail: string,
  folder = 'all'
): string {
  const cleanOrg = (orgId || '').trim();
  const cleanUser = (userId || '').trim();
  const cleanEmail = (mailboxEmail || '').toLowerCase().trim();
  const cleanFolder = (folder || 'all').toLowerCase().trim();
  if (!cleanOrg || !cleanUser || !cleanEmail) return '';
  return `${cleanOrg}::${cleanUser}::${cleanEmail}::${cleanFolder}`;
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'accountKey' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Removes legacy origin-wide localStorage snapshot and legacy email-only IndexedDB database on upgrade.
 */
export function purgeLegacyLocalStorageSnapshot(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(LEGACY_LOCALSTORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  try {
    if ('indexedDB' in window) {
      window.indexedDB.deleteDatabase(LEGACY_DB_NAME);
    }
  } catch {
    // ignore
  }
}

export async function readCachedEmails<T>(
  orgId: string,
  userId: string,
  mailboxEmail: string,
  folder = 'all'
): Promise<MailboxSnapshot<T> | null> {
  const key = buildCacheAccountKey(orgId, userId, mailboxEmail, folder);
  if (!key) return null;
  const db = await openCacheDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      db.close();
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const val = req.result as MailboxSnapshot<T> | undefined;
        if (
          val &&
          val.updatedAt >= Date.now() - 86400_000 &&
          Array.isArray(val.emails) &&
          val.orgId === orgId.trim() &&
          val.userId === userId.trim() &&
          val.mailboxEmail === mailboxEmail.toLowerCase().trim()
        ) {
          resolve(val);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function writeCachedEmails<T>(
  orgId: string,
  userId: string,
  mailboxEmail: string,
  emails: T[],
  total: number,
  folder = 'all',
  state?: string | null
): Promise<void> {
  const key = buildCacheAccountKey(orgId, userId, mailboxEmail, folder);
  if (!key) return;
  const snapshot: MailboxSnapshot<T> = {
    accountKey: key, orgId: orgId.trim(), userId: userId.trim(),
    mailboxEmail: mailboxEmail.toLowerCase().trim(), folder: folder.toLowerCase().trim(),
    emails: emails.slice(0, 250), total, state: state ?? null, updatedAt: Date.now(),
  };
  const put = async (evict: boolean) => {
    const db = await openCacheDb();
    if (!db) return;
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        if (!evict) {
          store.put(snapshot);
          return;
        }
        const entries: Array<{ key: IDBValidKey; age: number }> = [];
        const cursor = store.openCursor();
        cursor.onsuccess = () => {
          const row = cursor.result;
          if (row) {
            if (row.primaryKey !== key) entries.push({ key: row.primaryKey, age: row.value.updatedAt || 0 });
            row.continue();
            return;
          }
          entries.sort((a, b) => a.age - b.age);
          for (const entry of entries.slice(0, Math.max(1, Math.ceil(entries.length / 4)))) store.delete(entry.key);
        };
      });
    } finally {
      db.close();
    }
  };

  try {
    await put(false);
  } catch (error) {
    try {
      if ((error as DOMException | null)?.name !== 'QuotaExceededError') throw error;
      // Commit eviction separately so an oversized replacement cannot undo it.
      await put(true);
      await put(false);
    } catch (retryError) {
      console.warn('[Mail cache] IndexedDB write failed.', (retryError as DOMException | null)?.name);
    }
  }
}

export async function clearCachedEmails(): Promise<void> {
  if (typeof window === 'undefined') return;
  const db = await openCacheDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        db.close();
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onabort = tx.onerror = () => {
          console.warn('[Mail cache] IndexedDB clear failed.', tx.error?.name);
          resolve();
        };
      } catch {
        resolve();
      }
    });
  }
  try {
    if ('indexedDB' in window) {
      window.indexedDB.deleteDatabase(LEGACY_DB_NAME);
    }
  } catch {
    // ignore
  }
}

const PRIVATE_STORAGE_PREFIXES = [
  'revletmail_cache_owner',
  'revletmail_user_settings_',
  'revletmail_sieve_rules',
  'revletmail_command_palette_recent',
  'revlet_user_snippets',
  'revlet_mdn_handled_ids',
  'revlet_trusted_senders',
  'revlet_blocked_senders',
  'revlet_display_name_',
  'revlet_signature_',
  'revlet_snoozed_until_map',
  'revlet_setting_',
  'revletmail_platform_state',
];

export async function clearAllPrivateClientStorage(): Promise<void> {
  if (typeof window === 'undefined') return;
  const clearing = clearCachedEmails();
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && PRIVATE_STORAGE_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
  try {
    sessionStorage.clear();
  } catch {
    // ignore
  }
  await clearing;
}

export type AuthClearReason = 'logout' | 'revoked' | 'account_switch';

export function broadcastAuthClear(reason: AuthClearReason): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
      ch.postMessage({ type: 'AUTH_CLEAR', reason, ts: Date.now(), sender: AUTH_BROADCAST_SENDER });
      ch.close();
    }
  } catch {
    // ignore
  }
  try {
    localStorage.setItem(AUTH_CLEAR_STORAGE_PING, `${reason}:${Date.now()}`);
    localStorage.removeItem(AUTH_CLEAR_STORAGE_PING);
  } catch {
    // ignore
  }
}

export function subscribeAuthClear(onClear: (reason: AuthClearReason) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  let ch: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
      ch.onmessage = (ev) => {
        if (ev.data?.type === 'AUTH_CLEAR' && ev.data.sender !== AUTH_BROADCAST_SENDER) {
          onClear((ev.data.reason as AuthClearReason) || 'logout');
        }
      };
    }
  } catch {
    // ignore
  }

  const onStorage = (ev: StorageEvent) => {
    if (ev.key === AUTH_CLEAR_STORAGE_PING && ev.newValue) {
      const reason = ev.newValue.split(':')[0] as AuthClearReason;
      onClear(reason || 'logout');
    }
  };
  window.addEventListener('storage', onStorage);

  return () => {
    if (ch) {
      try {
        ch.close();
      } catch {}
    }
    window.removeEventListener('storage', onStorage);
  };
}
