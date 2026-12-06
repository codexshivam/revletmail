'use client';

import { useEffect } from 'react';

export function RuntimeScriptGuard() {
  useEffect(() => {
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
