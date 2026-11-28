'use client';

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

interface StepUpMfaModalProps {
  isOpen: boolean;
  onClose: () => void;
  actionLabel?: string;
  onVerified: (stepUpToken: string) => void;
}

function sanitizeMfaError(input: unknown, fallback = 'Could not verify. Try again.'): string {
  const raw = typeof input === 'string' ? input : (input as any)?.message || '';
  if (!raw) return fallback;
  if (/webauthn|fido2|totp|firebase|firestore|stalwart|jmap|notallowederror|abort|securityerror/i.test(raw)) {
    if (/cancel|notallowederror|abort/i.test(raw)) {
      return 'Verification was cancelled or timed out.';
    }
    return fallback;
  }
  return raw;
}

function toBuf(b64u: string): ArrayBuffer {
  const b64 = (b64u + '='.repeat((4 - (b64u.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

function toB64u(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let str = '';
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function StepUpMfaModal({
  isOpen,
  onClose,
  actionLabel = 'Verify your identity to continue.',
  onVerified,
}: StepUpMfaModalProps) {
  const [tab, setTab] = useState<'totp' | 'passkey' | 'email' | 'backup'>('totp');
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [passkeyCount, setPasskeyCount] = useState(0);
  const [secondaryEmail, setSecondaryEmail] = useState('');
  const [secondaryVerified, setSecondaryVerified] = useState(false);
  const [backupRemaining, setBackupRemaining] = useState(0);

  const [totpCode, setTotpCode] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [backupCode, setBackupCode] = useState('');
  const [emailSent, setEmailSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setTotpCode('');
    setEmailCode('');
    setBackupCode('');
    setEmailSent(false);
    fetch('/api/auth/mfa')
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && d.mfa) {
          setTotpEnabled(Boolean(d.mfa.totpEnabled));
          setPasskeyCount(Array.isArray(d.mfa.passkeys) ? d.mfa.passkeys.length : 0);
          setSecondaryEmail(d.mfa.secondaryEmail || '');
          setSecondaryVerified(Boolean(d.mfa.secondaryEmailVerified));
          setBackupRemaining(Number(d.mfa.backupCodesRemaining || 0));
          if (d.mfa.totpEnabled) setTab('totp');
          else if ((d.mfa.passkeys || []).length > 0) setTab('passkey');
          else if (d.mfa.secondaryEmailVerified) setTab('email');
          else if (Number(d.mfa.backupCodesRemaining || 0) > 0) setTab('backup');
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
        body: JSON.stringify({ action: 'step_up_verify', method: 'totp', code: totpCode }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || 'Verification failed');
      onVerified(d.stepUpToken);
      onClose();
    } catch (e: any) {
      setError(sanitizeMfaError(e, 'Invalid code'));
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
      if (!optRes.ok || !opt.ok) throw new Error(opt.error || 'Passkey verification failed');

      const cred = (await navigator.credentials.get({
        publicKey: {
          challenge: toBuf(opt.challenge),
          ...(opt.rpId ? { rpId: opt.rpId } : {}),
          allowCredentials: (opt.allowCredentials || []).map((c: any) => ({
            id: toBuf(c.id),
            type: 'public-key',
          })),
          timeout: 60000,
          userVerification: 'preferred',
        },
      })) as PublicKeyCredential | null;

      if (!cred) throw new Error('Passkey verification cancelled');
      const resp = cred.response as AuthenticatorAssertionResponse;

      const verRes = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'step_up_verify',
          method: 'passkey',
          credentialId: toB64u(cred.rawId),
          clientDataJSON: toB64u(resp.clientDataJSON),
          authenticatorData: toB64u(resp.authenticatorData),
          signature: toB64u(resp.signature),
        }),
      });
      const ver = await verRes.json();
      if (!verRes.ok || !ver.ok) throw new Error(ver.error || 'Passkey verification failed');
      onVerified(ver.stepUpToken);
      onClose();
    } catch (e: any) {
      setError(sanitizeMfaError(e, 'Passkey verification failed'));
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
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || 'Could not send email code');
      setEmailSent(true);
    } catch (e: any) {
      setError(sanitizeMfaError(e, 'Could not send email code'));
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
        body: JSON.stringify({ action: 'step_up_verify', method: 'secondary_email', code: emailCode }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || 'Invalid email code');
      onVerified(d.stepUpToken);
      onClose();
    } catch (e: any) {
      setError(sanitizeMfaError(e, 'Invalid email code'));
    } finally {
      setSubmitting(false);
    }
  };

  const verifyBackupCode = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'step_up_verify', method: 'backup_code', code: backupCode }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || 'Invalid backup code');
      onVerified(d.stepUpToken);
      onClose();
    } catch (e: any) {
      setError(sanitizeMfaError(e, 'Invalid backup code'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md bg-white">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="w-5 h-5 text-zinc-900" />
            Verification Required
          </DialogTitle>
          <DialogDescription className="text-xs">{actionLabel}</DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(v) => setTab(v as any)}>
          <TabsList className="grid grid-cols-4 w-full">
            <TabsTrigger value="totp" className="text-[11px] gap-1 px-1.5">
              <Smartphone className="w-3 h-3" /> App
            </TabsTrigger>
            <TabsTrigger value="passkey" className="text-[11px] gap-1 px-1.5">
              <KeyRound className="w-3 h-3" /> Passkey
            </TabsTrigger>
            <TabsTrigger value="email" className="text-[11px] gap-1 px-1.5">
              <Mail className="w-3 h-3" /> Email
            </TabsTrigger>
            <TabsTrigger value="backup" className="text-[11px] gap-1 px-1.5">
              <ShieldCheck className="w-3 h-3" /> Backup
            </TabsTrigger>
          </TabsList>

          {error && (
            <div role="alert" className="mt-3 p-2.5 rounded bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <TabsContent value="totp" className="space-y-3 pt-3">
            {!totpEnabled ? (
              <p className="text-xs text-slate-500">Add an authenticator app in Sign-in security.</p>
            ) : (
              <>
                <Label className="text-xs">6-digit code</Label>
                <Input
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  placeholder="123456"
                  aria-label="6-digit code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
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
              <p className="text-xs text-slate-500">Add a passkey in Sign-in security.</p>
            ) : (
              <Button type="button" onClick={verifyPasskey} disabled={submitting} className="w-full">
                {submitting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Use passkey
              </Button>
            )}
          </TabsContent>

          <TabsContent value="email" className="space-y-3 pt-3">
            {!secondaryVerified ? (
              <p className="text-xs text-slate-500">Add a recovery email in Sign-in security.</p>
            ) : !emailSent ? (
              <Button type="button" variant="outline" onClick={sendEmailCode} disabled={submitting} className="w-full">
                Send code
              </Button>
            ) : (
              <>
                <Input
                  value={emailCode}
                  onChange={(e) => setEmailCode(e.target.value)}
                  placeholder="6-digit code"
                  aria-label="6-digit email code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  className="font-mono text-center"
                />
                <Button type="button" onClick={verifyEmailCode} disabled={submitting} className="w-full">
                  Verify code
                </Button>
              </>
            )}
          </TabsContent>

          <TabsContent value="backup" className="space-y-3 pt-3">
            {backupRemaining === 0 ? (
              <p className="text-xs text-slate-500">Get backup codes in Sign-in security.</p>
            ) : (
              <>
                <Label className="text-xs">Backup code ({backupRemaining} remaining)</Label>
                <Input
                  value={backupCode}
                  onChange={(e) => setBackupCode(e.target.value)}
                  placeholder="XXXX-XXXX"
                  aria-label="Backup code"
                  maxLength={9}
                  className="font-mono text-center uppercase"
                />
                <Button type="button" onClick={verifyBackupCode} disabled={submitting} className="w-full">
                  {submitting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Verify code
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
