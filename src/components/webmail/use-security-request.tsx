'use client';

import React, { useEffect, useRef, useState } from 'react';
import { StepUpMfaModal } from './step-up-mfa-modal';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

export function useSecurityRequest() {
  const pending = useRef<((credential: string | null) => void) | null>(null);
  const [challenge, setChallenge] = useState<'password' | 'mfa' | null>(null);
  const [password, setPassword] = useState('');
  const finish = (value: string | null) => {
    pending.current?.(value);
    pending.current = null;
    setPassword('');
    setChallenge(null);
  };
  useEffect(() => () => { pending.current?.(null); }, []);

  async function request(url: string, init?: RequestInit) {
    const response = await fetch(url, init);
    if (!init || response.status !== 403) return response;
    const { code } = await response.clone().json().catch(() => ({}));
    if (code !== 'CONFIRM_PASSWORD' && code !== 'MFA_STEP_UP_REQUIRED') return response;
    if (pending.current) return response;
    const credential = await new Promise<string | null>(resolve => {
      pending.current = resolve;
      setChallenge(code === 'CONFIRM_PASSWORD' ? 'password' : 'mfa');
    });
    if (!credential) return response;
    if (code === 'CONFIRM_PASSWORD') {
      return fetch(url, { ...init, body: JSON.stringify({ ...JSON.parse(String(init.body)), currentPassword: credential }) });
    }
    const headers = new Headers(init.headers);
    headers.set('x-revlet-stepup', credential);
    return fetch(url, { ...init, headers });
  }

  const dialog = <>
    <StepUpMfaModal isOpen={challenge === 'mfa'} onClose={() => finish(null)} onVerified={finish} />
    <Dialog open={challenge === 'password'} onOpenChange={open => { if (!open) finish(null); }}>
      <DialogContent>
        <DialogTitle>Confirm your password</DialogTitle>
        <form onSubmit={event => { event.preventDefault(); finish(password); }} className="space-y-3">
          <Input aria-label="Current password" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required />
          <Button type="submit">Continue</Button>
        </form>
      </DialogContent>
    </Dialog>
  </>;
  return { request, dialog };
}
