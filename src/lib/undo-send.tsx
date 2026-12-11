'use client';

import React from 'react';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';

export function offerUndoSend(options: {
  seconds: number;
  pending: Set<() => void>;
  send: () => void;
  undo: () => void;
}) {
  const { seconds, pending, send, undo } = options;
  const duration = ([0, 5, 10, 20, 30].includes(seconds) ? seconds : 5) * 1000;
  if (!duration) {
    send();
    return;
  }

  let active = true;
  const deadline = performance.now() + duration;
  const beforeUnload = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = '';
  };
  const cancel = () => {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    window.removeEventListener('beforeunload', beforeUnload);
    pending.delete(cancel);
    notice.dismiss();
  };
  const notice = toast({
    title: 'Message Sent',
    mailMotion: 'send',
    undoWindow: true,
    duration: Infinity,
    action: (
      <Button size="sm" variant="ghost" className="text-primary-foreground hover:text-primary-foreground"
        onClick={() => {
          if (!active) return;
          const expired = performance.now() >= deadline;
          cancel();
          if (expired) send();
          else undo();
        }}>
        Undo
      </Button>
    ),
  });
  const timer = window.setTimeout(() => {
    cancel();
    send();
  }, duration);
  pending.add(cancel);
  window.addEventListener('beforeunload', beforeUnload);
}
