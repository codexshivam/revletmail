"use client";

import { useEffect, useState } from 'react';

type Result = {
  deliveryState: 'queued' | 'delivered' | 'failed' | 'partial';
  recipientStatus: Array<{ email: string; state: 'queued' | 'delivered' | 'failed' | 'partial'; providerEvent?: string; smtpReply?: string }>;
};

const recipientStatus = (state: Result['recipientStatus'][number]) =>
  state.state === 'delivered' ? 'Accepted by recipient’s mail service' :
    state.state === 'failed' ? 'Delivery failed' :
      state.state === 'partial' ? 'Some group deliveries failed' :
      state.providerEvent === 'Send' || state.smtpReply?.startsWith('250') ? 'Sent for delivery' :
        state.providerEvent === 'DeliveryDelay' ? 'Delivery delayed' : 'Queued';

export function DeliveryStatus({ submissionId }: { submissionId: string }) {
  const [result, setResult] = useState<Result | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setUnavailable(false);
    const refresh = async () => {
      try {
        const response = await fetch(`/api/mail/delivery?submissionId=${encodeURIComponent(submissionId)}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setUnavailable(true);
          return;
        }
        const data = await response.json();
        if (!controller.signal.aborted) {
          setResult(data);
          setUnavailable(false);
        }
      } catch {
        if (!controller.signal.aborted) setUnavailable(true);
      }
    };
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 30000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [submissionId]);

  if (!result) {
    return <p className="text-xs text-muted-foreground">{unavailable ? 'Delivery information unavailable' : 'Checking delivery…'}</p>;
  }
  const summary = result.deliveryState === 'delivered' ? 'Accepted by all recipients’ mail services'
    : result.deliveryState === 'failed' ? 'Delivery failed'
      : result.deliveryState === 'partial' ? 'Some recipients could not be reached'
        : 'Awaiting delivery confirmation';
  return (
    <details className="my-2 rounded-md border border-border px-3 py-2 text-xs">
      <summary className="cursor-pointer font-medium">{summary}</summary>
      <ul className="mt-2 space-y-1 text-muted-foreground">
        {result.recipientStatus.map((recipient) => (
          <li key={recipient.email} className="flex flex-wrap justify-between gap-x-3">
            <span className="break-all">{recipient.email}</span><span>{recipientStatus(recipient)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
