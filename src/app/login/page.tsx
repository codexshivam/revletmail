"use client";

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import { Eye, EyeOff, Loader2, AlertCircle, Smartphone, KeyRound, Mail, ChevronDown, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { AuthFrame } from '@/components/layout/auth-frame';
import { TurnstileWidget } from '@/components/security/turnstile-widget';
import { sanitizeUserError } from '@/lib/sanitize-error';

export default function MailLoginPage() {
  const router = useRouter();
  const getSafeNextPath = () => {
    if (typeof window === 'undefined') return '/mail/inbox';
    const raw = new URLSearchParams(window.location.search).get('next');
    if (!raw) return '/mail/inbox';
    const trimmed = raw.trim();
    if (/[\x00-\x1f\x7f]/.test(raw) || !trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\') || trimmed.startsWith('/login')) {
      return '/mail/inbox';
    }
    return trimmed;
  };
  const { toast } = useToast();

  const [sessionNotice, setSessionNotice] = useState('');
  React.useEffect(() => {
    const reason = new URLSearchParams(window.location.search).get('sessionEnded');
    const messages = {
      paused: 'Your mailbox was paused. It can still receive mail. Contact your workspace administrator to restore access.',
      suspended: 'Your mailbox was suspended. Contact your workspace administrator to restore access.',
      inactive_domain: 'Your mailbox domain is inactive. Contact your workspace administrator to restore access.',
      revoked: 'Your session ended. Sign in again or contact your workspace administrator if you need help.',
    };
    if (reason && Object.hasOwn(messages, reason)) setSessionNotice(messages[reason as keyof typeof messages]);
  }, []);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  // Google-inspired 2-Step Verification / Enforce MFA state
  const [mfaStep, setMfaStep] = useState<'none' | 'verify' | 'enroll'>('none');

  React.useEffect(() => {
    const title = mfaStep === 'enroll' ? 'Set Up 2-Step Verification' : mfaStep === 'verify' ? '2-Step Verification' : 'Sign In';
    document.title = `${title} | RevletMail`;
  }, [mfaStep]);

  const [mfaUserEmail, setMfaUserEmail] = useState('');
  const [mfaMethod, setMfaMethod] = useState<'totp' | 'passkey' | 'secondary_email' | 'backup_code'>('totp');
  const [showMethodPicker, setShowMethodPicker] = useState(false);
  const [mfaStatus, setMfaStatus] = useState<{
    totpEnabled: boolean;
    passkeyCount: number;
    secondaryEmail: string;
    secondaryEmailVerified: boolean;
    backupCodesRemaining: number;
  } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);
  const [mfaEmailSent, setMfaEmailSent] = useState(false);
  const [enrollSecret, setEnrollSecret] = useState<string | null>(null);
  const [enrollQr, setEnrollQr] = useState<string | null>(null);
  const operation = React.useRef(false);
  const [cancelBusy, setCancelBusy] = useState(false);

  const loadMfaChallenge = async (fallbackEmail?: string) => {
    try {
      const res = await fetch('/api/auth/mfa', { cache: 'no-store' });
      if (!res.ok) throw new Error('Could not load verification. Please try signing in again.');
      const d = await res.json();
      if (d?.ok && d.mfaPending) {
        if (fallbackEmail) setMfaUserEmail(fallbackEmail);
        const totpOn = Boolean(d.mfa?.totpEnabled);
        const pkCount = Array.isArray(d.mfa?.passkeys) ? d.mfa.passkeys.length : 0;
        const secVerified = Boolean(d.mfa?.secondaryEmailVerified);
        setMfaStatus({
          totpEnabled: totpOn,
          passkeyCount: pkCount,
          secondaryEmail: d.mfa?.secondaryEmail || '',
          secondaryEmailVerified: secVerified,
          backupCodesRemaining: Number(d.mfa?.backupCodesRemaining || 0),
        });
        if (d.hasEnrolledMfa) {
          setMfaMethod(totpOn ? 'totp' : pkCount > 0 ? 'passkey' : secVerified ? 'secondary_email' : 'backup_code');
          setMfaStep('verify');
        } else {
          setMfaStep('enroll');
          const setupRes = await fetch('/api/auth/mfa', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'totp_setup' }),
          });
          const setupData = await setupRes.json().catch(() => ({}));
          if (!setupData?.ok || !setupData.secret) setErrorMessage('Could not start authenticator setup. Please sign in again.');
          if (setupData?.ok && setupData.secret) {
            setEnrollSecret(setupData.secret);
            if (setupData.otpauthUri) {
              setEnrollQr(await QRCode.toDataURL(setupData.otpauthUri, { width: 176, margin: 1 }).catch(() => null));
            }
          }
        }
      } else if (fallbackEmail) {
        throw new Error('The verification session is unavailable. Please sign in again.');
      }
    } catch {
      setErrorMessage('Could not load verification. Please try signing in again.');
    }
  };

  React.useEffect(() => {
    if (new URLSearchParams(window.location.search).get('mfa') === '1' && !operation.current) {
      operation.current = true;
      setIsLoading(true);
      void loadMfaChallenge().finally(() => { operation.current = false; setIsLoading(false); });
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (operation.current) return;
    if (!navigator.onLine) {
      setErrorMessage("You’re offline. Reconnect to sign in.");
      return;
    }
    setErrorMessage(null);

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage('Please enter a valid organization email address.');
      return;
    }

    if (!password) {
      setErrorMessage('Please enter your mailbox password.');
      return;
    }

    operation.current = true;
    setIsLoading(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        signal: AbortSignal.timeout(20_000),
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: trimmedEmail,
          password,
          turnstileToken,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.ok) {
        throw new Error(
          sanitizeUserError(data.error, res.status >= 500 ? 'Sign-in is temporarily unavailable. Try again.' : 'Unable to sign in. Check your email and password.')
        );
      }

      setPassword('');
      if (data.mfaRequired || data.mfaEnforceSetup || data.authState === 'mfa_setup_required' || data.authState === 'mfa_verification_required') {
        setMfaUserEmail(data.user?.email || trimmedEmail);
        await loadMfaChallenge(data.user?.email || trimmedEmail);
        return;
      }

      toast({
        title: 'Signed In Successfully',
        description: `Welcome back, ${data.user?.displayName || trimmedEmail}.`,
      });

      // Force full page reload or router push to refresh context with authenticated session
      router.replace(getSafeNextPath());
    } catch (err: any) {
      setTurnstileToken(null);
      setTurnstileResetKey(key => key + 1);
      const safeMessage = sanitizeUserError(err, 'Unable to sign in. Please try again.');
      setErrorMessage(safeMessage);
      toast({
        variant: 'destructive',
        title: 'Sign In Failed',
        description: safeMessage,
      });
    } finally {
      operation.current = false;
      setIsLoading(false);
    }
  };

  const handleVerifyMfa = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (operation.current) return;
    operation.current = true;
    setErrorMessage(null);
    setMfaBusy(true);
    try {
      if (mfaStep === 'enroll') {
        const res = await fetch('/api/auth/mfa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'totp_enable', code: mfaCode }),
        });
        const d = await res.json();
        if (!res.ok || !d.ok) throw new Error(d.error || 'Invalid 6-digit code.');
        toast({ title: '2-Step Verification Enabled' });
        router.replace(getSafeNextPath());
        return;
      }

      if (mfaMethod === 'passkey') {
        const optRes = await fetch('/api/auth/mfa', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'passkey_assert_options' }),
        });
        const opt = await optRes.json();
        if (!opt.ok) throw new Error(opt.error || 'Passkey challenge failed.');
        const toBuf = (s: string) => {
          const b = atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
          const a = new Uint8Array(b.length);
          for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
          return a.buffer;
        };
        const toB64u = (buf: ArrayBuffer) => {
          const bytes = new Uint8Array(buf);
          let str = '';
          for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
          return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        };
        const cred = (await navigator.credentials.get({
          publicKey: {
            challenge: toBuf(opt.challenge),
            ...(opt.rpId ? { rpId: opt.rpId } : {}),
            allowCredentials: opt.allowCredentials.map((c: { id: string }) => ({
              id: toBuf(c.id),
              type: 'public-key',
            })),
            userVerification: 'required',
            timeout: 60000,
          },
        })) as PublicKeyCredential | null;
        if (!cred) throw new Error('Passkey verification was cancelled.');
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
        if (!verRes.ok || !ver.ok) throw new Error(ver.error || 'Passkey verification failed.');
        router.replace(getSafeNextPath());
        return;
      }

      const verRes = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'step_up_verify',
          method: mfaMethod,
          code: mfaCode,
        }),
      });
      const ver = await verRes.json();
      if (!verRes.ok || !ver.ok) throw new Error(ver.error || 'Invalid verification code.');
      router.replace(getSafeNextPath());
    } catch (err: any) {
      setErrorMessage(sanitizeUserError(err, 'Verification failed.'));
    } finally {
      operation.current = false;
      setMfaBusy(false);
    }
  };

  const handleSendMfaEmailCode = async () => {
    if (operation.current) return;
    operation.current = true;
    setErrorMessage(null);
    setMfaBusy(true);
    try {
      const res = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'secondary_email_send' }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.error || 'Failed to send code.');
      setMfaEmailSent(true);
      toast({ title: 'Verification code sent', description: `Check ${mfaStatus?.secondaryEmail}` });
    } catch (err: any) {
      setErrorMessage(sanitizeUserError(err, 'Could not send code.'));
    } finally {
      operation.current = false;
      setMfaBusy(false);
    }
  };

  const handleSwitchMailAccount = async () => {
    if (operation.current) return;
    operation.current = true;
    setCancelBusy(true);
    try {
      const result = await fetch('/api/auth/logout', { method: 'POST' });
      if (!result.ok) throw new Error('Could not end this sign-in session. Try again.');
      setPassword('');
      setTurnstileToken(null);
      setTurnstileResetKey(key => key + 1);
      setMfaStep('none');
      setMfaCode('');
      setMfaEmailSent(false);
      setShowMethodPicker(false);
      setMfaStatus(null);
      setEnrollSecret(null);
      setEnrollQr(null);
      setErrorMessage(null);
    } catch {
      setErrorMessage('Could not end this sign-in session. Try again.');
    } finally {
      operation.current = false;
      setCancelBusy(false);
    }
  };

  if (mfaStep !== 'none') {
    return (
      <AuthFrame>
        <div className="w-full max-w-md space-y-6">
          <div className="bg-card border border-border rounded-panel p-6 sm:p-8 shadow-sm space-y-6 text-left">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-border bg-muted text-xs font-medium text-foreground">
                  <span className="h-2 w-2 rounded-full bg-primary" />
                  <span className="truncate max-w-[200px]">{mfaUserEmail || email || 'Account'}</span>
                </div>
                <button
                  type="button"
                  onClick={handleSwitchMailAccount}
                  disabled={mfaBusy || cancelBusy}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                >
                  <ArrowLeft className="size-4" />
                  Switch account
                </button>
              </div>
              <div className="space-y-1">
                <h1 className="text-xl sm:text-2xl font-semibold text-foreground tracking-tight">
                  {mfaStep === 'enroll' ? 'Protect your mailbox' : '2-Step Verification'}
                </h1>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {mfaStep === 'enroll'
                    ? 'Your organization enforces 2-Step Verification. Scan the QR code below with your authenticator app to continue.'
                    : 'To help keep your mailbox safe, verify it’s really you using your second factor.'}
                </p>
              </div>
            </div>

            {errorMessage && (
              <div className="p-3 rounded-control bg-status-error-surface border border-destructive/30 flex items-start gap-2 text-xs text-destructive">
                <AlertCircle className="size-4 text-destructive shrink-0 mt-0.5" />
                <div className="leading-relaxed flex-1">{errorMessage}</div>
              </div>
            )}

            {mfaStep === 'enroll' ? (
              <form onSubmit={handleVerifyMfa} className="space-y-4">
                <div className="p-4 rounded-panel border border-border bg-muted/60 flex flex-col sm:flex-row items-center gap-4">
                  {enrollQr && (
                    <div className="p-2 rounded-control bg-card border border-border shrink-0">
                      <img src={enrollQr} alt="Authenticator QR Code" className="w-40 h-40" />
                    </div>
                  )}
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="text-xs font-medium text-foreground">Manual setup key</div>
                    <div className="p-2 rounded-control bg-card border border-border font-mono text-xs break-all select-all text-foreground">
                      {enrollSecret || 'Generating key...'}
                    </div>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="mail-enroll-code" className="text-xs font-medium text-foreground">
                    Enter 6-digit code from app
                  </Label>
                  <Input
                    id="mail-enroll-code"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    placeholder="000000"
                    maxLength={6}
                    autoFocus
                    className="font-mono tracking-widest"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={mfaBusy || cancelBusy || !enrollSecret || mfaCode.trim().length < 6}
                  className="w-full"
                >
                  {mfaBusy ? 'Verifying...' : 'Verify & Open Mailbox'}
                </Button>
              </form>
            ) : showMethodPicker ? (
              <div className="space-y-2">
                <p className="text-xs font-medium text-foreground">Choose how you want to sign in:</p>
                {mfaStatus?.totpEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      setMfaMethod('totp');
                      setShowMethodPicker(false);
                      setMfaCode('');
                      setErrorMessage(null);
                    }}
                    className="w-full p-3 rounded-control border border-border hover:border-ring hover:bg-muted flex items-center gap-3 text-left transition-colors"
                  >
                    <Smartphone className="size-4 text-foreground shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-foreground">Authenticator app</div>
                      <div className="text-xs text-muted-foreground">Time-based 6-digit verification code</div>
                    </div>
                  </button>
                )}
                {(mfaStatus?.passkeyCount || 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMfaMethod('passkey');
                      setShowMethodPicker(false);
                      setErrorMessage(null);
                    }}
                    className="w-full p-3 rounded-control border border-border hover:border-ring hover:bg-muted flex items-center gap-3 text-left transition-colors"
                  >
                    <KeyRound className="size-4 text-foreground shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-foreground">Passkey or Security Key</div>
                      <div className="text-xs text-muted-foreground">Touch ID, Face ID, or hardware key</div>
                    </div>
                  </button>
                )}
                {mfaStatus?.secondaryEmailVerified && (
                  <button
                    type="button"
                    onClick={() => {
                      setMfaMethod('secondary_email');
                      setShowMethodPicker(false);
                      setMfaCode('');
                      setErrorMessage(null);
                    }}
                    className="w-full p-3 rounded-control border border-border hover:border-ring hover:bg-muted flex items-center gap-3 text-left transition-colors"
                  >
                    <Mail className="size-4 text-foreground shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-foreground">Recovery email ({mfaStatus.secondaryEmail})</div>
                      <div className="text-xs text-muted-foreground">One-time verification code</div>
                    </div>
                  </button>
                )}
                {(mfaStatus?.backupCodesRemaining || 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMfaMethod('backup_code');
                      setShowMethodPicker(false);
                      setMfaCode('');
                      setErrorMessage(null);
                    }}
                    className="w-full p-3 rounded-control border border-border hover:border-ring hover:bg-muted flex items-center gap-3 text-left transition-colors"
                  >
                    <KeyRound className="size-4 text-foreground shrink-0" />
                    <div>
                      <div className="text-xs font-semibold text-foreground">Use a backup code</div>
                      <div className="text-xs text-muted-foreground">Single-use recovery code ({mfaStatus?.backupCodesRemaining} remaining)</div>
                    </div>
                  </button>
                )}
              </div>
            ) : (
              <form onSubmit={handleVerifyMfa} className="space-y-4">
                {mfaMethod === 'totp' && (
                  <div className="space-y-2">
                    <Label htmlFor="mail-totp-code" className="text-xs font-medium text-foreground">
                      Enter the 6-digit code from your Authenticator app
                    </Label>
                    <Input
                      id="mail-totp-code"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="000000"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      autoFocus
                      className="font-mono tracking-widest"
                    />
                  </div>
                )}

                {mfaMethod === 'passkey' && (
                  <div className="p-4 rounded-panel border border-border bg-muted/60 space-y-2 text-left">
                    <KeyRound className="size-5 text-foreground" />
                    <p className="text-xs font-medium text-foreground">Verify with your Passkey</p>
                    <p className="text-xs text-muted-foreground">
                      Click Next to complete biometric or hardware security key verification.
                    </p>
                  </div>
                )}

                {mfaMethod === 'secondary_email' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 p-3 rounded-control border border-border bg-muted/60">
                      <span className="text-xs text-foreground truncate">{mfaStatus?.secondaryEmail}</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={mfaBusy}
                        onClick={handleSendMfaEmailCode}
                        className="shrink-0"
                      >
                        {mfaEmailSent ? 'Resend code' : 'Send code'}
                      </Button>
                    </div>
                    <Input
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="6-digit email code"
                      maxLength={6}
                      className="font-mono tracking-widest"
                    />
                  </div>
                )}

                {mfaMethod === 'backup_code' && (
                  <div className="space-y-2">
                    <Label htmlFor="mail-backup-code" className="text-xs font-medium text-foreground">
                      Enter a single-use backup code
                    </Label>
                    <Input
                      id="mail-backup-code"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="XXXX-XXXX"
                      autoComplete="one-time-code"
                      autoFocus
                      className="font-mono tracking-widest uppercase"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowMethodPicker(true)}
                    className="text-xs font-medium text-foreground hover:underline inline-flex items-center gap-1"
                  >
                    Try another way
                    <ChevronDown className="size-4" />
                  </button>
                  <Button
                    type="submit"
                    disabled={mfaBusy || (mfaMethod !== 'passkey' && mfaCode.trim().length < 6)}
                  >
                    {mfaBusy ? 'Verifying...' : 'Next'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame>
      <div className="w-full max-w-md space-y-6">
        {/* Main card */}
        <div className="bg-card border border-border rounded-panel p-6 sm:p-8 shadow-sm space-y-6 text-left">
          <div className="space-y-1.5 text-left">
            <h1 className="text-xl sm:text-2xl font-semibold text-foreground tracking-tight">
              Sign in to RevletMail
            </h1>
          </div>

          {errorMessage && (
            <div role="alert" aria-live="assertive" className="p-3 rounded-control bg-status-error-surface border border-destructive/30 flex items-start gap-2 text-xs text-destructive animate-in fade-in">
              <AlertCircle className="size-4 text-destructive shrink-0 mt-0.5" />
              <div className="leading-relaxed flex-1">{errorMessage}</div>
            </div>
          )}

          {sessionNotice && <p role="status" className="rounded-lg border border-border bg-muted px-4 py-3 text-sm text-foreground">{sessionNotice}</p>}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email" className="text-xs font-medium text-foreground">
                Work email address
              </Label>
              <Input
                id="email"
                type="email"
                required
                autoComplete="email"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isLoading}
                className="font-mono"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="password" className="text-xs font-medium text-foreground">
                Mailbox password
              </Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="••••••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isLoading}
                  className="pr-10 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors focus:outline-none"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff className="size-4" />
                  ) : (
                    <Eye className="size-4" />
                  )}
                </button>
              </div>
            </div>

            <TurnstileWidget
              action="mail-login"
              resetKey={turnstileResetKey}
              onToken={setTurnstileToken}
            />

            <Button
              type="submit"
              disabled={isLoading}
              loading={isLoading}
              className="w-full"
            >
              {isLoading ? 'Signing in...' : 'Sign in'}
            </Button>
          </form>

          {/* Institutional note & Support link */}
          <div className="pt-3 border-t border-border space-y-2">
            <p className="text-xs text-muted-foreground leading-relaxed text-left">
              Mail accounts are provisioned and managed by organization administrators in the{' '}
              <a
                href="https://app.revlet.me/home"
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="font-medium text-foreground underline underline-offset-2 hover:text-muted-foreground"
              >
                Revlet Admin Center
              </a>
              . Contact your workspace administrator if you need your password reset.
            </p>
            <p className="text-xs text-muted-foreground text-center sm:text-left">
              Need help?{' '}
              <a
                href="https://app.revlet.me/support"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-foreground hover:text-foreground underline underline-offset-2"
              >
                Visit Revlet Support
              </a>
              {' · '}
              <a
                href="https://revlet.me/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-foreground hover:text-foreground underline underline-offset-2"
              >
                About Revlet
              </a>
            </p>
          </div>
        </div>
      </div>
    </AuthFrame>
  );
}
