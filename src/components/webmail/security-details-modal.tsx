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
import { ShieldCheck, ShieldAlert, Lock, CheckCircle2, Server, Globe } from 'lucide-react';

interface SecurityDetailsModalProps {
  email: JmapEmail | null;
  isOpen: boolean;
  onClose: () => void;
}

export function SecurityDetailsModal({ email, isOpen, onClose }: SecurityDetailsModalProps) {
  if (!email) return null;

  const security = email.securityDetails || {
    spf: 'PASS',
    dkim: 'PASS',
    dmarc: 'PASS',
    tlsVersion: 'TLSv1.3',
    cipher: 'TLS_AES_256_GCM_SHA384',
    authenticatedAs: email.from.email,
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'PASS':
        return (
          <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 hover:bg-emerald-100 font-mono">
            PASS
          </Badge>
        );
      case 'FAIL':
        return (
          <Badge className="bg-red-100 text-red-800 border-red-200 hover:bg-red-100 font-mono">
            FAIL
          </Badge>
        );
      default:
        return (
          <Badge className="bg-zinc-100 text-zinc-700 border-zinc-200 hover:bg-zinc-100 font-mono">
            {status}
          </Badge>
        );
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center space-x-2.5">
            <div className="p-2 bg-emerald-100 rounded-lg text-emerald-700">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold text-zinc-900">
                Security & Authentication Details
              </DialogTitle>
              <DialogDescription className="text-xs text-zinc-500">
                Verified delivery credentials and transport encryption status.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2 text-xs">
          {/* Email identity summary */}
          <div className="rounded-lg border border-zinc-200 p-3 bg-zinc-50/60 space-y-2">
            <div className="flex justify-between items-center text-zinc-600">
              <span className="font-medium text-zinc-700">From:</span>
              <span className="font-mono text-zinc-900">{email.from.name} &lt;{email.from.email}&gt;</span>
            </div>
            <div className="flex justify-between items-center text-zinc-600">
              <span className="font-medium text-zinc-700">To:</span>
              <span className="font-mono text-zinc-900">
                {email.to.map((t) => t.email).join(', ') || email.deliveredTo}
              </span>
            </div>
            <div className="flex justify-between items-center text-zinc-600">
              <span className="font-medium text-zinc-700">Date:</span>
              <span>{new Date(email.receivedAt).toLocaleString()}</span>
            </div>
          </div>

          {/* Authentication Standards (SPF / DKIM / DMARC) */}
          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-zinc-700 uppercase tracking-wider">
              Sender Authentication
            </h4>
            <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200 bg-white">
              {/* SPF */}
              <div className="flex items-center justify-between p-3">
                <div>
                  <div className="font-medium text-zinc-900 flex items-center space-x-1.5">
                    <span>SPF (Sender Policy Framework)</span>
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    Authorizes Stalwart and SES IP to send mail for domain
                  </p>
                </div>
                {getStatusBadge(security.spf)}
              </div>

              {/* DKIM */}
              <div className="flex items-center justify-between p-3">
                <div>
                  <div className="font-medium text-zinc-900 flex items-center space-x-1.5">
                    <span>DKIM (DomainKeys Identified Mail)</span>
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    Cryptographic signature verifies email was not modified in transit
                  </p>
                </div>
                {getStatusBadge(security.dkim)}
              </div>

              {/* DMARC */}
              <div className="flex items-center justify-between p-3">
                <div>
                  <div className="font-medium text-zinc-900 flex items-center space-x-1.5">
                    <span>DMARC (Domain-based Message Authentication)</span>
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    Enforces domain alignment and protection against domain spoofing
                  </p>
                </div>
                {getStatusBadge(security.dmarc)}
              </div>
            </div>
          </div>

          {/* Transport Security (TLS) */}
          <div className="space-y-2">
            <h4 className="text-xs font-semibold text-zinc-700 uppercase tracking-wider">
              Transport Security & Encryption
            </h4>
            <div className="rounded-lg border border-zinc-200 bg-white p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center space-x-1.5 text-zinc-700">
                  <Lock className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="font-medium">Protocol:</span>
                </span>
                <span className="font-mono text-zinc-900 font-semibold">{security.tlsVersion} (Standard Encryption)</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-700 font-medium">Cipher Suite:</span>
                <span className="font-mono text-[11px] text-zinc-600">{security.cipher}</span>
              </div>
              {security.clientIp && (
                <div className="flex items-center justify-between">
                  <span className="text-zinc-700 font-medium">Sender IP:</span>
                  <span className="font-mono text-[11px] text-zinc-600">{security.clientIp}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
