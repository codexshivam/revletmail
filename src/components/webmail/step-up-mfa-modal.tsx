'use client';

import React, { useEffect, useRef, useState } from 'react';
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
import { cn } from '@/lib/utils';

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

  const totpInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);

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

  // Auto-focus the active input when modal opens or tab changes
  useEffect(() => {
    if (!isOpen) return;
    const focusInput = () => {
      if (tab === 'totp') totpInputRef.current?.focus();
      else if (tab === 'email') emailInputRef.current?.focus();
      else if (tab === 'backup') backupInputRef.current?.focus();
    };
    focusInput();
  }, [isOpen, tab, emailSent]);

  const handleTotpPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasteData = e.clipboardData.getData('text');
    const digits = pasteData.replace(/\D/g, '');
    if (digits.length === 6) {
      setTotpCode(digits);
      void verifyTotp(digits);
    } else {
      setTotpCode(digits.slice(0, 6));
    }
  };

  const handleEmailPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasteData = e.clipboardData.getData('text');
    const digits = pasteData.replace(/\D/g, '');
    if (digits.length === 6) {
      setEmailCode(digits);
      void verifyEmailCode(digits);
    } else {
      setEmailCode(digits.slice(0, 6));
    }
  };

  const handleBackupPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasteData = e.clipboardData.getData('text');
    const cleaned = pasteData.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length === 8) {
      setBackupCode(cleaned);
      void verifyBackupCode(cleaned);
    } else {
      setBackupCode(cleaned.slice(0, 8));
    }
  };

  const handleTotpKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.repeat) void verifyTotp();
  };

  const handleEmailKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.repeat) void verifyEmailCode();
  };

  const handleBackupKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.repeat) void verifyBackupCode();
  };

  const verifyTotp = async (code = totpCode) => {
    if (submitting || code.length !== 6) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'step_up_verify', method: 'totp', code }),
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
          userVerification: 'required',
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

  const verifyEmailCode = async (code = emailCode) => {
    if (submitting || code.length !== 6) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'step_up_verify', method: 'secondary_email', code }),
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

  const verifyBackupCode = async (code = backupCode) => {
    if (submitting || code.length !== 8) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'step_up_verify', method: 'backup_code', code }),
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
      <DialogContent className="sm:max-w-md bg-card">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="w-5 h-5 text-foreground" />
            Verification Required
          </DialogTitle>
          <DialogDescription className="text-xs">{actionLabel}</DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={v => { if (!submitting) { setError(null); setTab(v as typeof tab); } }}>
          {(() => {
            const enrolledCount = (totpEnabled ? 1 : 0) + (passkeyCount > 0 ? 1 : 0) + (secondaryVerified ? 1 : 0) + (backupRemaining > 0 ? 1 : 0);
            const gridColsClass = enrolledCount === 1 ? 'grid-cols-1' : enrolledCount === 2 ? 'grid-cols-2' : enrolledCount === 3 ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-4';
            return (
              <TabsList className={cn('grid w-full', gridColsClass)}>
                {totpEnabled && (
                  <TabsTrigger value="totp" className="min-w-0 gap-1 px-2 text-xs">
                    <Smartphone className="w-3 h-3" /> App
                  </TabsTrigger>
                )}
                {passkeyCount > 0 && (
                  <TabsTrigger value="passkey" className="min-w-0 gap-1 px-2 text-xs">
                    <KeyRound className="w-3 h-3" /> Passkey
                  </TabsTrigger>
                )}
                {secondaryVerified && (
                  <TabsTrigger value="email" className="min-w-0 gap-1 px-2 text-xs">
                    <Mail className="w-3 h-3" /> Email
                  </TabsTrigger>
                )}
                {backupRemaining > 0 && (
                  <TabsTrigger value="backup" className="min-w-0 gap-1 px-2 text-xs">
                    <ShieldCheck className="w-3 h-3" /> Backup
                  </TabsTrigger>
                )}
              </TabsList>
            );
          })()}

          {error && (tab === 'passkey' || (tab === 'email' && !emailSent)) && (
            <div role="alert" className="mt-3 p-2.5 rounded bg-status-error-surface border border-status-error/35 text-status-error text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <TabsContent value="totp" className="space-y-3 pt-3">
            {!totpEnabled ? (
              <p className="text-xs text-muted-foreground">Add an authenticator app in Sign-in security.</p>
            ) : (
              <>
                <Label className="text-xs">6-digit code</Label>
                <Input
                  ref={totpInputRef}
                  autoFocus={tab === 'totp'}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                  onPaste={handleTotpPaste}
                  onKeyDown={handleTotpKeyDown}
                  placeholder="123456"
                  aria-label="6-digit code"
                  aria-describedby={error && tab === 'totp' ? 'totp-error' : undefined}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  className="font-mono text-center"
                />
                {error && tab === 'totp' && (
                  <p id="totp-error" className="mt-1 text-xs text-status-error" role="alert">
                    {error}
                  </p>
                )}
                <Button type="button" onClick={() => void verifyTotp()} disabled={submitting || totpCode.length !== 6} className="w-full">
                  {submitting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Verify
                </Button>
              </>
            )}
          </TabsContent>

          <TabsContent value="passkey" className="space-y-3 pt-3">
            {passkeyCount === 0 ? (
              <p className="text-xs text-muted-foreground">Add a passkey in Sign-in security.</p>
            ) : (
              <Button type="button" onClick={verifyPasskey} disabled={submitting} className="w-full">
                {submitting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />} Use passkey
              </Button>
            )}
          </TabsContent>

          <TabsContent value="email" className="space-y-3 pt-3">
            {!secondaryVerified ? (
              <p className="text-xs text-muted-foreground">Add a recovery email in Sign-in security.</p>
            ) : !emailSent ? (
              <Button type="button" variant="outline" onClick={sendEmailCode} disabled={submitting} className="w-full">
                Send code
              </Button>
            ) : (
              <>
                <Input
                  ref={emailInputRef}
                  autoFocus={tab === 'email'}
                  value={emailCode}
                  onChange={(e) => setEmailCode(e.target.value.replace(/\D/g, ''))}
                  onPaste={handleEmailPaste}
                  onKeyDown={handleEmailKeyDown}
                  placeholder="6-digit code"
                  aria-label="6-digit email code"
                  aria-describedby={error && tab === 'email' ? 'email-error' : undefined}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  className="font-mono text-center"
                />
                {error && tab === 'email' && (
                  <p id="email-error" className="mt-1 text-xs text-status-error" role="alert">
                    {error}
                  </p>
                )}
                <Button type="button" onClick={() => void verifyEmailCode()} disabled={submitting || emailCode.length !== 6} className="w-full">
                  Verify code
                </Button>
              </>
            )}
          </TabsContent>

          <TabsContent value="backup" className="space-y-3 pt-3">
            {backupRemaining === 0 ? (
              <p className="text-xs text-muted-foreground">Get backup codes in Sign-in security.</p>
            ) : (
              <>
                <Label className="text-xs">Backup code ({backupRemaining} remaining)</Label>
                <Input
                  ref={backupInputRef}
                  autoFocus={tab === 'backup'}
                  value={backupCode}
                  onChange={(e) => setBackupCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  onPaste={handleBackupPaste}
                  onKeyDown={handleBackupKeyDown}
                  placeholder="XXXX-XXXX"
                  aria-label="Backup code"
                  aria-describedby={error && tab === 'backup' ? 'backup-error' : undefined}
                  maxLength={9}
                  className="font-mono text-center uppercase"
                />
                {error && tab === 'backup' && (
                  <p id="backup-error" className="mt-1 text-xs text-status-error" role="alert">
                    {error}
                  </p>
                )}
                <Button type="button" onClick={() => void verifyBackupCode()} disabled={submitting || backupCode.length < 8} className="w-full">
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
