'use client';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Clock, RefreshCw } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { localMailDay, mailDayLabel } from '@/lib/mail-day';

interface ScheduledItem {
  id: string;
  subject: string;
  to?: string[];
  cc?: string[];
  bcc?: string[];
  sendAt: string;
  status: 'scheduled' | 'dispatching' | 'failed';
  canRetry: boolean;
  hasDraft: boolean;
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const button = 'min-h-11 rounded-lg border border-zinc-200 px-3 text-sm font-medium text-zinc-800 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50';

function localDateTime(iso: string) {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function ScheduledMessages({ onCompose }: { onCompose: () => void }) {
  const [items, setItems] = useState<ScheduledItem[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(0);
  const refreshId = useRef(0);
  const [dialog, setDialog] = useState<{ item: ScheduledItem; mode: 'time' | 'cancel' } | null>(null);
  const [time, setTime] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const id = ++refreshId.current;
    setNow(Date.now());
    setRefreshing(true);
    const current = () => id === refreshId.current && !signal?.aborted;
    try {
      const res = await fetch('/api/mail/scheduled', { cache: 'no-store', signal });
      const data = await res.json();
      if (!res.ok || !data.ok || !Array.isArray(data.scheduled)) throw new Error();
      if (!current()) return;
      setItems(data.scheduled);
      setLoadError(false);
    } catch {
      if (current()) setLoadError(true);
    } finally {
      if (current()) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const update = () => { if (!document.hidden) void refresh(controller.signal); };
    update();
    const timer = window.setInterval(update, 30_000);
    window.addEventListener('revlet-scheduled-changed', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      controller.abort();
      refreshId.current++;
      window.clearInterval(timer);
      window.removeEventListener('revlet-scheduled-changed', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [refresh]);

  const submit = async () => {
    if (!dialog || busy) return;
    const { item, mode } = dialog;
    const date = new Date(time);
    if (mode === 'time' && (!Number.isFinite(date.getTime()) || time !== localDateTime(date.toISOString()) || date.getTime() <= Date.now())) {
      setError('Choose a valid time in the future.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch(
        mode === 'cancel' ? `/api/mail/scheduled?id=${encodeURIComponent(item.id)}` : '/api/mail/scheduled',
        mode === 'cancel' ? { method: 'DELETE' } : {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: item.id, sendAt: date.toISOString() }),
        },
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(res.status === 404 || res.status === 409 ? 'This message changed. Check Scheduled or Sent.' : 'Could not save your change. Try again.');
        void refresh();
        return;
      }
      setItems((previous) => previous?.flatMap((entry) => entry.id !== item.id ? [entry] : mode === 'time'
        ? [{ ...entry, sendAt: date.toISOString(), status: 'scheduled' }]
        : []) ?? null);
      setDialog(null);
      toast({ title: mode === 'time' ? 'Send time updated' : item.status === 'failed' ? 'Removed from Scheduled' : 'Send cancelled', mailMotion: 'schedule' });
      void refresh();
    } catch {
      setError('Could not save your change. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="scheduled-heading" className="mail-list-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain bg-white">
      <div className="mx-auto w-full max-w-3xl px-4 pb-6 sm:px-6">
        <div className="flex items-center justify-between gap-3 border-b border-zinc-200 py-2 sm:py-3">
          <h1 id="scheduled-heading" className="text-base font-semibold leading-6 text-zinc-950">Scheduled</h1>
          <button type="button" aria-label="Refresh scheduled messages" data-mail-icon-motion disabled={refreshing} className={`${button} grid size-11 place-items-center px-0`} onClick={() => void refresh()}>
            <RefreshCw size={17} aria-hidden="true" className={refreshing ? 'motion-safe:animate-spin' : undefined} />
          </button>
        </div>
        {loadError && (
          <div role="status" className="flex items-center justify-between gap-3 border-b border-zinc-200 py-3 text-sm text-zinc-700">
            Could not load scheduled messages.
            <button type="button" className={button} onClick={() => void refresh()}>Try again</button>
          </div>
        )}
        {!loadError && items === null && <p role="status" className="py-6 text-sm text-zinc-600">Loading scheduled messages…</p>}
        {!loadError && items?.length === 0 && (
          <div className="flex flex-col items-center px-3 py-16 text-center">
            <Clock size={24} aria-hidden="true" className="mail-envelope mb-3 text-zinc-500" />
            <h2 className="text-base font-semibold">No scheduled messages</h2>
            <p className="mt-1 text-sm text-zinc-600">Choose when to send while writing a message.</p>
            <button type="button" className={`${button} mt-5`} onClick={onCompose}>Write a message</button>
          </div>
        )}
        <ul className="divide-y divide-zinc-200">
          {items?.map((item, index) => {
            const recipients = [...(item.to || []), ...(item.cc || []), ...(item.bcc || [])];
            const sendTime = Date.parse(item.sendAt);
            const minutes = Math.ceil((sendTime - now) / 60_000);
            const timeLeft = item.status === 'scheduled' && now && Number.isFinite(sendTime)
              ? minutes <= 0 ? 'Waiting to send' : minutes <= 60 ? `In ${minutes} min` : null
              : null;
            const day = localMailDay(item.sendAt);
            const showDivider = index === 0 || day !== localMailDay(items[index - 1].sendAt);
            return (
              <Fragment key={item.id}>
                {showDivider && (
                  <li role="presentation" className="sticky top-0 z-10 flex items-center gap-2 bg-zinc-50 px-2 py-1.5 text-xs font-semibold text-zinc-700">
                    <h2>{day ? <time dateTime={day}>{mailDayLabel(item.sendAt, new Date(now))}</time> : 'Date unavailable'}</h2>
                    <span aria-hidden="true" className="h-px flex-1 bg-zinc-200" />
                  </li>
                )}
                <li className="flex min-w-0 flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="break-words text-[15px] font-semibold">{item.subject || '(No subject)'}</p>
                    <p className="mt-0.5 truncate text-sm text-zinc-600" title={recipients.join(', ')}>
                      {recipients[0]}{recipients.length > 1 && ` +${recipients.length - 1}`}
                    </p>
                    <p className="mt-1 text-sm text-zinc-600">
                      {item.status === 'failed'
                        ? item.canRetry ? 'Could not send' : 'Send status unknown. Check Sent.'
                        : item.status === 'dispatching' ? <span key="sending" className="inline-block">Sending…</span>
                          : Number.isFinite(sendTime) ? (
                            <>
                              <time dateTime={item.sendAt}>{dateFormat.format(sendTime)}</time>
                              {timeLeft && <span key={timeLeft} className="ml-2 inline-block rounded bg-zinc-100 px-1.5 text-xs text-zinc-700">{timeLeft}</span>}
                            </>
                          ) : 'Send time unavailable'}
                    </p>
                  </div>
                  {item.status !== 'dispatching' && (
                    <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                      {item.canRetry && <button type="button" className={button} onClick={() => {
                        setError('');
                        setTime(localDateTime(new Date(Math.max(Date.now() + 60_000, sendTime || 0)).toISOString()));
                        setDialog({ item, mode: 'time' });
                      }}>{item.status === 'failed' ? 'Try again' : 'Change time'}</button>}
                      <button type="button" className={button} onClick={() => { setError(''); setDialog({ item, mode: 'cancel' }); }}>
                        {item.status === 'failed' ? 'Remove' : 'Cancel send'}
                      </button>
                    </div>
                  )}
                </li>
              </Fragment>
            );
          })}
        </ul>
      </div>
      <Dialog open={Boolean(dialog)} onOpenChange={(open) => { if (!open && !busy) setDialog(null); }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-xl">
          <DialogHeader>
            <DialogTitle>{dialog?.mode === 'time' ? 'Choose a send time' : dialog?.item.status === 'failed' ? 'Remove from Scheduled?' : 'Cancel this send?'}</DialogTitle>
            <DialogDescription>
              {dialog?.mode === 'time' ? 'Times use your device’s time zone.' : dialog?.item.hasDraft ? 'Check Drafts to keep editing.' : 'This removes the message from Scheduled.'}
            </DialogDescription>
          </DialogHeader>
          <form className="min-w-0 space-y-4" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
            {dialog?.mode === 'time' && (
              <label className="block text-sm font-medium">
                Date and time
                <input type="datetime-local" required value={time} onChange={(event) => { setTime(event.target.value); setError(''); }}
                  className="mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-zinc-300 bg-white px-2 text-base" />
              </label>
            )}
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <DialogFooter className="gap-2">
              <button type="button" className={button} disabled={busy} onClick={() => setDialog(null)}>{dialog?.mode === 'time' ? 'Close' : 'Go back'}</button>
              <button type="submit" className={`${button} border-zinc-950 bg-zinc-950 text-white hover:bg-zinc-800`} disabled={busy}>
                {busy ? 'Saving…' : dialog?.mode === 'time' ? 'Save time' : dialog?.item.status === 'failed' ? 'Remove' : 'Cancel send'}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
