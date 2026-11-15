"use client";

import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ShieldCheck, Smartphone, KeyRound, Mail, Loader2, AlertCircle } from 'lucide-react';

function bufferToBase64Url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let str = '';
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBuffer(b64u: string): ArrayBuffer {
  const pad = '='.repeat((4 - (b64u.length % 4)) % 4);
  const b64 = (b64u + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr.buffer;
}

interface StepUpMfaModalProps {
  isOpen: boolean;
  onClose: () => void;
  actionLabel?: string;
  onVerified: (stepUpToken: string) => void;
}

export function StepUpMfaModal({
  isOpen,
  onClose,
  actionLabel = 'Verify your identity to proceed with this security action.',
  onVerified,
}: StepUpMfaModalProps) {
  const [tab, setTab] = useState<'totp' | 'passkey' | 'email'>('totp');
  const [totpCode, setTotpCode] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [emailSent, setEmailSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [passkeyCount, setPasskeyCount] = useState(0);
  const [secondaryVerified, setSecondaryVerified] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setTotpCode('');
    setEmailCode('');
    setEmailSent(false);
    fetch('/api/auth/mfa')
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && d.mfa) {
          setTotpEnabled(Boolean(d.mfa.totpEnabled));
          setPasskeyCount(Array.isArray(d.mfa.passkeys) ? d.mfa.passkeys.length : 0);
          setSecondaryVerified(Boolean(d.mfa.secondaryEmailVerified));
        }
      })
      .catch(() => {});
  }, [isOpen]);

  const verifyTotp = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'step_up_verify', method: 'totp', code: totpCode.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Verification failed');
      onVerified(data.stepUpToken);
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Verification failed');
    } finally {
      setSubmitting(false);
    }
  };

  const verifyPasskey = async () => {
    if (typeof window === 'undefined' || !window.PublicKeyCredential) {
      setError('Passkeys are not supported in this browser.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const optRes = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'passkey_assert_options' }),
      });
      const opt = await optRes.json();
      if (!optRes.ok || !opt.ok) throw new Error(opt.error || 'Could not start passkey');

      const assertion = (await navigator.credentials.get({
        publicKey: {
          challenge: base64UrlToBuffer(opt.challenge),
          allowCredentials: (opt.allowCredentials || []).map((c: any) => ({
            id: base64UrlToBuffer(c.id),
            type: 'public-key',
          })),
          userVerification: 'preferred',
          timeout: 60000,
        },
      })) as PublicKeyCredential | null;

      if (!assertion) throw new Error('Passkey prompt cancelled.');
      const response = assertion.response as AuthenticatorAssertionResponse;

      const verRes = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'step_up_verify',
          method: 'passkey',
          credentialId: bufferToBase64Url(assertion.rawId),
          clientDataJSON: bufferToBase64Url(response.clientDataJSON),
        }),
      });
      const ver = await verRes.json();
      if (!verRes.ok || !ver.ok) throw new Error(ver.error || 'Passkey verification failed');
      onVerified(ver.stepUpToken);
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Passkey verification failed');
    } finally {
      setSubmitting(false);
    }
  };

  const sendEmailCode = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'secondary_email_send' }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to send code');
      setEmailSent(true);
    } catch (e: any) {
      setError(e?.message || 'Failed to send code');
    } finally {
      setSubmitting(false);
    }
  };

  const verifyEmailCode = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'step_up_verify', method: 'secondary_email', code: emailCode.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Invalid code');
      onVerified(data.stepUpToken);
      onClose();
    } catch (e: any) {
      setError(e?.message || 'Invalid code');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md bg-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="w-5 h-5 text-blue-600" />
            Step-Up MFA Verification
          </DialogTitle>
          <DialogDescription className="text-xs">{actionLabel}</DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(v) => setTab(v as any)}>
          <TabsList className="grid grid-cols-3 w-full">
            <TabsTrigger value="totp" className="text-xs gap-1">
              <Smartphone className="w-3.5 h-3.5" /> Authenticator
            </TabsTrigger>
            <TabsTrigger value="passkey" className="text-xs gap-1">
              <KeyRound className="w-3.5 h-3.5" /> Passkey
            </TabsTrigger>
            <TabsTrigger value="email" className="text-xs gap-1">
              <Mail className="w-3.5 h-3.5" /> Backup Email
            </TabsTrigger>
          </TabsList>

          {error && (
            <div className="mt-3 p-2.5 rounded bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <TabsContent value="totp" className="space-y-3 pt-3">
            {!totpEnabled ? (
              <p className="text-xs text-slate-500">Enroll Authenticator App in Settings → Security &amp; MFA first.</p>
            ) : (
              <>
                <Label className="text-xs">6-Digit Code</Label>
                <Input
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="123456"
                  maxLength={6}
                  className="font-mono text-center"
                />
                <Button type="button" onClick={verifyTotp} disabled={submitting} className="w-full">
                  {submitting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Verify
                </Button>
              </>
            )}
          </TabsContent>

          <TabsContent value="passkey" className="space-y-3 pt-3">
            {passkeyCount === 0 ? (
              <p className="text-xs text-slate-500">Register a Passkey in Settings → Security &amp; MFA first.</p>
            ) : (
              <Button type="button" onClick={verifyPasskey} disabled={submitting} className="w-full">
                {submitting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Use Passkey
              </Button>
            )}
          </TabsContent>

          <TabsContent value="email" className="space-y-3 pt-3">
            {!secondaryVerified ? (
              <p className="text-xs text-slate-500">Verify a secondary email in Settings → Security &amp; MFA first.</p>
            ) : !emailSent ? (
              <Button type="button" variant="outline" onClick={sendEmailCode} disabled={submitting} className="w-full">
                Send Verification Code
              </Button>
            ) : (
              <>
                <Input
                  value={emailCode}
                  onChange={(e) => setEmailCode(e.target.value)}
                  placeholder="6-digit code"
                  maxLength={6}
                  className="font-mono text-center"
                />
                <Button type="button" onClick={verifyEmailCode} disabled={submitting} className="w-full">
                  Verify Email Code
                </Button>
              </>
            )}
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose} className="text-xs">
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
