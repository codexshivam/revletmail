'use client';

/**
 * Lightweight IndexedDB cache for RevletMail messages.
 * Scoped per-account so switching mailboxes never mixes cached data,
 * enabling instant 0ms inbox hydration on reload and offline resilience
 * without blocking the main thread or hitting localStorage's 5MB limit.
 */

const DB_NAME = 'revletmail_cache_v1';
const DB_VERSION = 1;
const STORE_NAME = 'mailbox_snapshots';

interface MailboxSnapshot<T = unknown> {
  accountKey: string;
  emails: T[];
  total: number;
  updatedAt: number;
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

export async function readCachedEmails<T>(accountEmail: string): Promise<MailboxSnapshot<T> | null> {
  const key = (accountEmail || '').toLowerCase().trim();
  if (!key) return null;
  const db = await openCacheDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const val = req.result as MailboxSnapshot<T> | undefined;
        resolve(val && Array.isArray(val.emails) ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function writeCachedEmails<T>(
  accountEmail: string,
  emails: T[],
  total: number
): Promise<void> {
  const key = (accountEmail || '').toLowerCase().trim();
  if (!key) return;
  const db = await openCacheDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({
        accountKey: key,
        emails: emails.slice(0, 250),
        total,
        updatedAt: Date.now(),
      } satisfies MailboxSnapshot<T>);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearCachedEmails(accountEmail?: string): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      if (accountEmail) {
        store.delete(accountEmail.toLowerCase().trim());
      } else {
        store.clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
