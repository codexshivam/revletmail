'use client';

import { useCallback, useSyncExternalStore } from 'react';

export type MailDensity = 'compact' | 'standard' | 'comfortable';
const defaultDensity: MailDensity = 'standard';
const changedEvent = 'revletmail:density-changed';
const fallback = new Map<string, MailDensity>();

export function useMailDensity(orgId?: string, userId?: string) {
  const key = orgId && userId ? `revletmail:density:${orgId}:${userId}` : null;
  const subscribe = useCallback((notify: () => void) => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) notify();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(changedEvent, notify);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(changedEvent, notify);
    };
  }, [key]);
  const read = useCallback((): MailDensity => {
    if (!key) return defaultDensity;
    try {
      const value = localStorage.getItem(key);
      if (value === 'compact' || value === 'standard' || value === 'comfortable') return value;
    } catch {
      return fallback.get(key) ?? defaultDensity;
    }
    return defaultDensity;
  }, [key]);
  const density = useSyncExternalStore(subscribe, read, () => defaultDensity);
  const setDensity = useCallback((value: MailDensity) => {
    if (!key) return;
    try {
      localStorage.setItem(key, value);
    } catch {
      fallback.set(key, value);
    }
    window.dispatchEvent(new Event(changedEvent));
  }, [key]);
  return [density, setDensity] as const;
}
