'use client';

import { useEffect } from 'react';
import { stripScriptPayloads } from '@/lib/input-script-guard';

/**
 * Runtime client-side protection:
 * 1. Displays a DevTools Self-XSS warning and disables `window.eval` in production.
 * 2. Strips script tags, `javascript:` URIs, and inline `on*=` handlers from
 *    all `<input>`, `<textarea>`, and `[contenteditable]` fields on input/paste.
 */
export function RuntimeScriptGuard() {
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') {
      try {
        // eslint-disable-next-line no-console
        console.warn(
          '%cSTOP! RevletMail Security Notice',
          'color:#dc2626;font-size:20px;font-weight:700;',
        );
        // eslint-disable-next-line no-console
        console.warn(
          'Running or pasting scripts in the browser console is disabled and can compromise your mailbox.',
        );
      } catch {
        // Ignore console lockouts
      }

      try {
        Object.defineProperty(window, 'eval', {
          value: () => {
            throw new Error('eval() is disabled by RevletMail security policy.');
          },
          writable: false,
          configurable: false,
        });
        Object.defineProperty(window, 'Function', {
          value: () => {
            throw new Error(
              'Function() constructor is disabled by RevletMail security policy.',
            );
          },
          writable: false,
          configurable: false,
        });
        const nativeSetTimeout = window.setTimeout.bind(window);
        window.setTimeout = ((handler: TimerHandler, ...args: unknown[]) => {
          if (typeof handler === 'string') {
            throw new Error(
              'String-based setTimeout() is disabled by RevletMail security policy.',
            );
          }
          return nativeSetTimeout(handler, ...(args as [number?]));
        }) as typeof window.setTimeout;
        const nativeSetInterval = window.setInterval.bind(window);
        window.setInterval = ((handler: TimerHandler, ...args: unknown[]) => {
          if (typeof handler === 'string') {
            throw new Error(
              'String-based setInterval() is disabled by RevletMail security policy.',
            );
          }
          return nativeSetInterval(handler, ...(args as [number?]));
        }) as typeof window.setInterval;
      } catch {
        // Already non-configurable
      }
    }

    const handleInput = (event: Event) => {
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement
      ) {
        if (target.type === 'password' || target.type === 'file') return;
        const cleaned = stripScriptPayloads(target.value);
        if (cleaned !== target.value) {
          const pos = target.selectionStart ?? cleaned.length;
          target.value = cleaned;
          try {
            target.setSelectionRange(pos, pos);
          } catch {
            // Input type may not support selection range
          }
        }
      } else if (target instanceof HTMLElement && target.isContentEditable) {
        const current = target.innerHTML;
        const cleaned = stripScriptPayloads(current);
        if (cleaned !== current) {
          target.innerHTML = cleaned;
        }
      }
    };

    const handlePaste = (event: ClipboardEvent) => {
      const target = event.target;
      if (
        !(target instanceof HTMLInputElement) &&
        !(target instanceof HTMLTextAreaElement) &&
        !(target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }
      if (target instanceof HTMLInputElement && target.type === 'password') {
        return;
      }
      const pasted = event.clipboardData?.getData('text/plain');
      if (!pasted) return;
      const cleaned = stripScriptPayloads(pasted);
      if (cleaned !== pasted) {
        event.preventDefault();
        if (
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement
        ) {
          const start = target.selectionStart ?? target.value.length;
          const end = target.selectionEnd ?? target.value.length;
          target.setRangeText(cleaned, start, end, 'end');
          target.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          document.execCommand('insertText', false, cleaned);
        }
      }
    };

    document.addEventListener('input', handleInput, true);
    document.addEventListener('paste', handlePaste, true);
    return () => {
      document.removeEventListener('input', handleInput, true);
      document.removeEventListener('paste', handlePaste, true);
    };
  }, []);

  return null;
}
