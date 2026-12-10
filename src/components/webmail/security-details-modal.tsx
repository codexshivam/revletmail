"use client";

import React from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { JmapEmail } from '@/types/schema';
import { ShieldCheck, ShieldAlert, Lock } from 'lucide-react';

interface SecurityDetailsModalProps {
  email: JmapEmail | null;
  isOpen: boolean;
  onClose: () => void;
}

export function SecurityDetailsModal({ email, isOpen, onClose }: SecurityDetailsModalProps) {
  if (!email) return null;
  if (email.isSummaryOnly) {
    return (
      <Dialog open={isOpen} onOpenChange={open => { if (!open) onClose(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Message security</DialogTitle>
            <DialogDescription role="status">Authentication details are available after the full message loads.</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    );
  }

  const security = email.securityDetails || {
    spf: 'NONE',
    dkim: 'NONE',
    dmarc: 'NONE',
    tlsVersion: 'Not reported',
  };

  const senderDomain = (email.from.email || '').split('@')[1] || '';
  const allPassed =
    security.spf === 'PASS' && security.dkim === 'PASS' && security.dmarc === 'PASS';

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'PASS':
        return (
          <Badge className="bg-status-success/10 text-status-success border-status-success/30 hover:bg-status-success/10">
            Passed
          </Badge>
        );
      case 'FAIL':
        return (
          <Badge className="bg-status-error-surface text-status-error border-status-error/35 hover:bg-status-error-surface">
            Failed
          </Badge>
        );
      default:
        return (
          <Badge className="bg-muted text-foreground/90 border-border hover:bg-muted">
            {status === 'NONE' ? 'Unavailable' : 'Could not verify'}
          </Badge>
        );
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-md sm:max-w-lg max-h-[85dvh] overflow-y-auto rounded-xl">
        <DialogHeader>
          <div className="flex items-center space-x-2.5">
            <div
              className={`p-2 rounded-lg ${
                allPassed
                  ? 'bg-status-success/10 text-status-success'
                  : 'bg-status-pending-surface text-status-pending'
              }`}
            >
              {allPassed ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <ShieldAlert className="w-5 h-5" />
              )}
            </div>
            <div>
              <DialogTitle className="text-base font-semibold text-foreground">
                Message security
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Checks recorded when this message arrived.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2 text-xs">
          {/* Email identity summary */}
          <div className="rounded-lg border border-border p-3 bg-muted space-y-2">
            <div className="flex justify-between items-start gap-4 text-muted-foreground">
              <span className="font-medium text-foreground/90 shrink-0">From:</span>
              <span className="font-mono text-foreground text-right break-all">
                {email.from.name ? `${email.from.name} ` : ''}&lt;{email.from.email}&gt;
              </span>
            </div>
            <div className="flex justify-between items-start gap-4 text-muted-foreground">
              <span className="font-medium text-foreground/90 shrink-0">To:</span>
              <span className="font-mono text-foreground text-right break-all">
                {email.to.length > 0
                  ? email.to.map((t) => t.email).join(', ')
                  : email.deliveredTo}
              </span>
            </div>
            {email.cc && email.cc.length > 0 && (
              <div className="flex justify-between items-start gap-4 text-muted-foreground">
                <span className="font-medium text-foreground/90 shrink-0">Cc:</span>
                <span className="font-mono text-foreground text-right break-all">
                  {email.cc.map((c) => c.email).join(', ')}
                </span>
              </div>
            )}
            <div className="flex justify-between items-start gap-4 text-muted-foreground">
              <span className="font-medium text-foreground/90 shrink-0">Date:</span>
              <span className="text-right text-foreground">
                {new Date(email.receivedAt).toLocaleString()}
              </span>
            </div>
            {senderDomain && (
              <div className="flex justify-between items-start gap-4 text-muted-foreground">
                <span className="font-medium text-foreground/90 shrink-0">Sender domain</span>
                <span className="font-mono text-foreground text-right break-all">
                  {senderDomain}
                </span>
              </div>
            )}
          </div>

          {/* Authentication Standards (SPF / DKIM / DMARC) */}
          <div className="space-y-2">
            <h4 className="text-sm font-semibold text-foreground">
              Sender checks
            </h4>
            {(email.folder === 'sent' || email.folder === 'drafts') && (
              <p className="text-xs text-muted-foreground">
                Inbound SPF, DKIM, and DMARC verification applies to received messages rather than outbound {email.folder === 'sent' ? 'Sent' : 'Draft'} copies.
              </p>
            )}
            <div className="divide-y divide-border rounded-lg border border-border bg-card">
              <div className="flex items-center justify-between p-3 gap-3">
                <div>
                  <div className="font-medium text-foreground">
                    Sending address
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Checked whether the sender allowed this connection.
                  </p>
                </div>
                {getStatusBadge(security.spf)}
              </div>

              <div className="flex items-center justify-between p-3 gap-3">
                <div>
                  <div className="font-medium text-foreground">
                    Message signature
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Checked whether the signature matches the message.
                  </p>
                </div>
                {getStatusBadge(security.dkim)}
              </div>

              <div className="flex items-center justify-between p-3 gap-3">
                <div>
                  <div className="font-medium text-foreground">
                    Sender match
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Checked whether the verified sender matches the From address.
                  </p>
                </div>
                {getStatusBadge(security.dmarc)}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm">
            <span className="inline-flex items-center gap-2 font-medium"><Lock size={15} /> Encrypted in transit</span>
            <span className="text-xs font-medium text-foreground">
              {/^TLS/i.test(security.tlsVersion) ? `Confirmed (${security.tlsVersion})` : 'Unavailable'}
            </span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
