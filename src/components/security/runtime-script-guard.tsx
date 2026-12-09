'use client';

import { useEffect } from 'react';

const CONSOLE_METHODS = [
  'log',
  'info',
  'warn',
  'error',
  'debug',
  'trace',
  'table',
  'dir',
  'group',
  'groupCollapsed',
  'groupEnd',
] as const;

export function RuntimeScriptGuard() {
  useEffect(() => {
    const isDesktop =
      typeof window !== 'undefined' &&
      window.matchMedia('(min-width: 768px)').matches;

    if (isDesktop) {
      try {
        const noop = () => {};
        for (const method of CONSOLE_METHODS) {
          try {
            Object.defineProperty(console, method, {
              value: noop,
              writable: false,
              configurable: true,
            });
          } catch {
            (console as unknown as Record<string, unknown>)[method] = noop;
          }
        }
      } catch {
        // Ignore console lockouts
      }
      return;
    }

    if (process.env.NODE_ENV === 'production') {
      try {
        // eslint-disable-next-line no-console
        console.error(
          '%cSTOP! RevletMail Security Notice',
          'color:#dc2626;font-size:20px;font-weight:700;',
        );
        // eslint-disable-next-line no-console
        console.error(
          'Running or pasting scripts in the browser console is dangerous and can compromise your mailbox.',
        );
      } catch {
        // Ignore console lockouts
      }
    }
  }, []);

  return null;
}
