'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarClock, ChevronLeft, Clock, Plus, RefreshCw, Trash2, AlertCircle } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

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
const shortDateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function localDateTime(iso: string) {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function ScheduledMessages({ onCompose }: { onCompose: () => void }) {
  const [items, setItems] = useState<ScheduledItem[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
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

  // Auto-select first scheduled message on desktop, matching Inbox/folder behavior
  useEffect(() => {
    if (!items || items.length === 0) {
      setSelectedId(null);
      return;
    }
    if (selectedId && items.some((i) => i.id === selectedId)) return;
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      setSelectedId(items[0].id);
    }
  }, [items, selectedId]);

  const selectedItem = items?.find((i) => i.id === selectedId) || null;

  const openReschedule = (item: ScheduledItem) => {
    const sendTime = Date.parse(item.sendAt);
    setError('');
    setTime(localDateTime(new Date(Math.max(Date.now() + 60_000, sendTime || 0)).toISOString()));
    setDialog({ item, mode: 'time' });
  };

  const openCancel = (item: ScheduledItem) => {
    setError('');
    setDialog({ item, mode: 'cancel' });
  };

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

  const totalCount = items?.length ?? 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-card">
      {/* Flush Folder Action Bar — matches Inbox/Sent/Drafts */}
      <div className={cn(
        'flex min-h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-2.5 text-foreground md:px-3',
        selectedItem && 'hidden md:flex'
      )}>
        <div className="flex items-center gap-2 min-w-0">
          <h1 id="scheduled-heading" className="min-w-0 truncate font-headline text-[15px] font-bold tracking-tight text-foreground pl-1">
            Scheduled
          </h1>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
          <span className="text-xs font-medium tabular-nums text-foreground/90" aria-live="polite">
            {items === null
              ? 'Loading…'
              : totalCount === 0
              ? '0 of 0'
              : `1–${totalCount} of ${totalCount}`}
          </span>
          <button
            type="button"
            aria-label="Refresh scheduled messages"
            title="Refresh scheduled messages"
            data-mail-icon-motion
            disabled={refreshing}
            onClick={() => void refresh()}
            className="flex size-8 items-center justify-center rounded-lg border border-border bg-card text-foreground/90 shadow-2xs hover:bg-muted hover:text-foreground disabled:opacity-40 transition-colors"
          >
            <RefreshCw className={cn('size-3.5', refreshing && 'animate-spin text-foreground')} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Master-Detail Split Pane */}
      <div className="flex-1 flex flex-row min-h-0 overflow-hidden">
        {/* Left List Column */}
        <div
          role="region"
          aria-labelledby="scheduled-heading"
          className={cn(
            'mail-list-scroll relative flex min-h-0 min-w-0 w-full shrink-0 flex-col overflow-y-auto overscroll-contain bg-card md:w-[340px] md:border-r md:border-border lg:w-[375px]',
            selectedItem && 'hidden md:flex'
          )}
        >
          {loadError && (
            <div role="status" className="flex items-center justify-between gap-3 border-b border-border bg-muted px-3.5 py-3 text-xs text-foreground/90">
              <span>Could not load scheduled messages.</span>
              <button
                type="button"
                onClick={() => void refresh()}
                className="rounded-md border border-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-muted"
              >
                Try again
              </button>
            </div>
          )}

          {!loadError && items === null ? (
            <div aria-label="Loading scheduled messages" role="status" className="divide-y divide-border">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="px-3.5 py-3.5 space-y-2 bg-card">
                  <div className="flex items-center justify-between">
                    <div className="h-3.5 w-32 rounded bg-secondary" />
                    <div className="h-3 w-16 rounded bg-muted" />
                  </div>
                  <div className="h-3.5 w-3/4 rounded bg-secondary" />
                  <div className="h-3 w-1/2 rounded bg-muted" />
                </div>
              ))}
            </div>
          ) : !loadError && items && items.length === 0 ? (
            <div className="p-8 text-center space-y-2.5 m-auto">
              <CalendarClock className="w-8 h-8 text-muted-foreground mx-auto stroke-[1.25]" />
              <p className="text-sm font-semibold text-foreground">No scheduled messages</p>
              <p className="text-xs text-muted-foreground max-w-xs mx-auto">
                Choose a future send time while composing a message.
              </p>
              <button
                type="button"
                onClick={onCompose}
                className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Compose</span>
              </button>
            </div>
          ) : (
            <ul className="list-none divide-y divide-border p-0">
              {items?.map((item) => {
                const isSelected = selectedItem?.id === item.id;
                const recipients = [...(item.to || []), ...(item.cc || []), ...(item.bcc || [])];
                const sendTime = Date.parse(item.sendAt);
                const minutes = Math.ceil((sendTime - now) / 60_000);
                const timeLeft = item.status === 'scheduled' && now && Number.isFinite(sendTime)
                  ? minutes <= 0 ? 'Sending soon' : minutes <= 60 ? `In ${minutes}m` : null
                  : null;
                const firstRecipient = recipients[0] || '(No recipient)';
                const extraCount = Math.max(0, recipients.length - 1);

                return (
                  <li
                    key={item.id}
                    onClick={() => setSelectedId(item.id)}
                    className={cn(
                      'group relative px-3.5 py-3.5 cursor-pointer transition-colors text-left flex gap-2.5',
                      isSelected ? 'bg-muted' : 'bg-card hover:bg-muted'
                    )}
                  >
                    {isSelected && (
                      <span className="hidden md:block absolute left-0 top-0 bottom-0 w-1 bg-primary" />
                    )}

                    <div className="flex-1 min-w-0 space-y-1.5">
                      {/* Top Row: Recipient + Send Time */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate text-[13px] font-bold text-foreground leading-snug">
                            to: {firstRecipient}{extraCount > 0 ? `, +${extraCount}` : ''}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] font-semibold text-foreground/90 tabular-nums shrink-0">
                          {Number.isFinite(sendTime) ? shortDateFormat.format(sendTime) : '—'}
                        </span>
                      </div>

                      {/* Subject */}
                      <div className="text-[13px] leading-5 font-semibold text-foreground truncate">
                        {item.subject || '(No Subject)'}
                      </div>

                      {/* Status / Countdown Row */}
                      <div className="flex items-center gap-1.5 text-[11px] font-medium">
                        {item.status === 'failed' ? (
                          <span className="inline-flex items-center gap-1 text-red-600 font-semibold">
                            <AlertCircle className="w-3 h-3 shrink-0" />
                            <span>{item.canRetry ? 'Could not send' : 'Send status unknown'}</span>
                          </span>
                        ) : item.status === 'dispatching' ? (
                          <span className="inline-flex items-center gap-1 text-foreground/90">
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>Sending…</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                            <Clock className="w-3 h-3 text-muted-foreground shrink-0" />
                            <span>Scheduled</span>
                            {timeLeft && (
                              <span className="rounded bg-secondary px-1.5 py-0.5 text-[11px] font-semibold text-foreground">
                                {timeLeft}
                              </span>
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Right Reading / Detail Pane */}
        <div
          className={cn(
            'flex-1 flex flex-col min-w-0 h-full overflow-y-auto overscroll-contain bg-card',
            !selectedItem && 'hidden md:flex'
          )}
        >
          {!selectedItem ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-muted px-6 text-center">
              <span aria-hidden="true" className="grid size-12 place-items-center rounded-xl border border-border bg-card text-muted-foreground shadow-2xs">
                <CalendarClock className="mail-envelope" size={20} strokeWidth={1.6} />
              </span>
              <div className="space-y-1">
                <p className="font-headline text-sm font-semibold text-foreground">
                  {totalCount === 0 ? 'No scheduled messages' : 'Select a scheduled message'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {totalCount === 0
                    ? 'Schedule an email from Compose to see it queued here.'
                    : 'Choose a scheduled message from the list to reschedule or cancel it.'}
                </p>
              </div>
            </div>
          ) : (
            <div className="mx-auto flex w-full max-w-[54rem] flex-1 flex-col space-y-4 p-4 md:p-6 lg:px-8">
              {/* Mobile Back Bar */}
              <div className="sticky top-0 z-20 -mx-4 -mt-4 flex min-h-12 shrink-0 items-center justify-between gap-1 border-b border-border bg-card px-3 md:hidden">
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="inline-flex min-h-10 items-center gap-1 px-2 -ml-1 rounded-lg text-sm font-medium text-foreground active:bg-muted"
                >
                  <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
                  <span>Scheduled</span>
                </button>
              </div>

              {/* Conversation Header & Segmented Action Widget */}
              <div className="flex flex-col gap-3 border-b border-border pb-4">
                <div className="flex flex-col gap-2.5 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1 space-y-1">
                    <h2 className="break-words font-headline text-xl font-bold leading-snug tracking-tight text-foreground md:text-[22px]">
                      {selectedItem.subject || '(No Subject)'}
                    </h2>
                    <div className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted px-2 py-0.5 text-[11px] font-semibold text-foreground/90">
                      <Clock className="w-3 h-3 text-muted-foreground" />
                      <span>
                        {selectedItem.status === 'failed'
                          ? selectedItem.canRetry ? 'Delivery failed — ready to retry' : 'Send status unknown — check Sent'
                          : selectedItem.status === 'dispatching'
                          ? 'Sending now…'
                          : Number.isFinite(Date.parse(selectedItem.sendAt))
                          ? `Scheduled for ${dateFormat.format(Date.parse(selectedItem.sendAt))}`
                          : 'Send time unavailable'}
                      </span>
                    </div>
                  </div>

                  {selectedItem.status !== 'dispatching' && (
                    <div className="inline-flex items-center rounded-lg border border-border bg-card divide-x divide-border shadow-2xs overflow-hidden shrink-0 self-start">
                      {selectedItem.canRetry && (
                        <button
                          type="button"
                          onClick={() => openReschedule(selectedItem)}
                          className="h-8 px-3 text-xs font-semibold text-foreground hover:bg-muted flex items-center gap-1.5 transition-colors"
                        >
                          <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                          <span>{selectedItem.status === 'failed' ? 'Try again' : 'Change time'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openCancel(selectedItem)}
                        className="h-8 px-3 text-xs font-semibold text-red-600 hover:bg-red-50 flex items-center gap-1.5 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-red-500" />
                        <span>{selectedItem.status === 'failed' ? 'Remove' : 'Cancel send'}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Delivery Details Card */}
              <div className="rounded-xl border border-border bg-muted p-4 space-y-2.5 text-xs">
                {selectedItem.to && selectedItem.to.length > 0 && (
                  <div className="flex items-start gap-2">
                    <span className="w-16 shrink-0 font-semibold text-muted-foreground">To</span>
                    <span className="min-w-0 flex-1 break-words font-medium text-foreground">
                      {selectedItem.to.join(', ')}
                    </span>
                  </div>
                )}
                {selectedItem.cc && selectedItem.cc.length > 0 && (
                  <div className="flex items-start gap-2">
                    <span className="w-16 shrink-0 font-semibold text-muted-foreground">Cc</span>
                    <span className="min-w-0 flex-1 break-words font-medium text-foreground">
                      {selectedItem.cc.join(', ')}
                    </span>
                  </div>
                )}
                {selectedItem.bcc && selectedItem.bcc.length > 0 && (
                  <div className="flex items-start gap-2">
                    <span className="w-16 shrink-0 font-semibold text-muted-foreground">Bcc</span>
                    <span className="min-w-0 flex-1 break-words font-medium text-foreground">
                      {selectedItem.bcc.join(', ')}
                    </span>
                  </div>
                )}
                <div className="flex items-start gap-2 pt-1 border-t border-border">
                  <span className="w-16 shrink-0 font-semibold text-muted-foreground">Send at</span>
                  <span className="min-w-0 flex-1 font-mono font-semibold text-foreground">
                    {Number.isFinite(Date.parse(selectedItem.sendAt))
                      ? dateFormat.format(Date.parse(selectedItem.sendAt))
                      : 'Unavailable'}
                  </span>
                </div>
                {selectedItem.hasDraft && (
                  <p className="pt-1 text-[11px] text-muted-foreground">
                    Cancel send to move this message back to Drafts if you need to edit the body or attachments.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Reschedule / Cancel Dialog */}
      <Dialog open={Boolean(dialog)} onOpenChange={(open) => { if (!open && !busy) setDialog(null); }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-xl border border-border bg-card">
          <DialogHeader>
            <DialogTitle className="font-headline text-base font-bold text-foreground">
              {dialog?.mode === 'time'
                ? 'Choose a send time'
                : dialog?.item.status === 'failed'
                ? 'Remove from Scheduled?'
                : 'Cancel this send?'}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {dialog?.mode === 'time'
                ? 'Times use your device’s time zone.'
                : dialog?.item.hasDraft
                ? 'Check Drafts to keep editing.'
                : 'This removes the message from Scheduled.'}
            </DialogDescription>
          </DialogHeader>
          <form className="min-w-0 space-y-4" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
            {dialog?.mode === 'time' && (
              <label className="block text-xs font-semibold text-foreground">
                Date and time
                <input
                  type="datetime-local"
                  required
                  value={time}
                  onChange={(event) => { setTime(event.target.value); setError(''); }}
                  className="mt-1.5 block h-9 w-full min-w-0 rounded-lg border border-border bg-card px-2.5 text-sm text-foreground focus:border-ring focus:outline-none"
                />
              </label>
            )}
            {error && <p role="alert" className="text-xs font-medium text-red-600">{error}</p>}
            <DialogFooter className="gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDialog(null)}
                className="h-8 rounded-lg border border-border bg-card px-3.5 text-xs font-medium text-foreground/90 hover:bg-muted disabled:opacity-50"
              >
                {dialog?.mode === 'time' ? 'Close' : 'Go back'}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-8 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {busy
                  ? 'Saving…'
                  : dialog?.mode === 'time'
                  ? 'Save time'
                  : dialog?.item.status === 'failed'
                  ? 'Remove'
                  : 'Cancel send'}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
