'use client';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useSecurityRequest } from './use-security-request';

type State = { devices: { id: string; label: string; createdAt: string }[]; blockedReason: string | null };
const endpoint = '/api/auth/app-passwords';

export function DevicePasswords({ email }: { email: string }) {
  const security = useSecurityRequest();
  const [state, setState] = useState<State | null>(null);
  const [label, setLabel] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const abort = new AbortController();
    fetch(endpoint, { signal: abort.signal, cache: 'no-store' }).then(async res => {
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (!abort.signal.aborted) setState(data);
    }).catch(() => { if (!abort.signal.aborted) setError('Could not load devices.'); });
    return () => abort.abort();
  }, []);
  async function change(method: 'POST' | 'DELETE', query = '') {
    setBusy(true);
    setError('');
    try {
      const res = await security.request(endpoint + query, { method, headers: { 'Content-Type': 'application/json' },
        body: method === 'POST' ? JSON.stringify({ label }) : undefined });
      const data = await res.json().catch(() => ({}));
      if (res.status === 403 && data.code === 'MFA_STEP_UP_REQUIRED') return;
      if (!res.ok) throw new Error(data.error || 'Could not update devices.');
      setState({ devices: data.devices, blockedReason: data.blockedReason });
      if (data.secret) { setSecret(data.secret); setLabel(''); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not update devices.'); }
    finally { setBusy(false); }
  }
  return <section className="min-w-0 space-y-4">
    <h3 className="font-semibold text-zinc-950">Device passwords</h3>
    <p className="break-words text-zinc-700">Use <code>{email}</code> and a device password on <code>mx.revlet.me</code>.</p>
    <p className="text-xs leading-relaxed text-zinc-600">SSL/TLS ports · IMAP 993 · POP3 995 · SMTP 465</p>
    {state && !state.blockedReason && <a className="underline" href="/api/auth/client-profile">Download Apple Mail profile</a>}
    {state?.blockedReason && <p>{state.blockedReason}</p>}
    <form className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={e => { e.preventDefault(); void change('POST'); }}>
      <Input aria-label="Device name" placeholder="Device name" maxLength={80} value={label} onChange={e => setLabel(e.target.value)} />
      <Button type="submit" disabled={!state || !!state.blockedReason || !label.trim() || busy}>Create password</Button>
    </form>
    {state?.devices?.map(device => <div key={device.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 py-3">
      <span className="min-w-0 break-words">{device.label} · {new Date(device.createdAt).toLocaleDateString()}</span>
      <Button type="button" variant="outline" disabled={busy} onClick={() => change('DELETE', '?id=' + encodeURIComponent(device.id))}>Revoke</Button>
    </div>)}
    {!!state?.devices?.length && <Button type="button" variant="outline" disabled={busy} onClick={() => { if (window.confirm('Revoke every device password for this mailbox?')) void change('DELETE', '?all=1'); }}>Revoke all devices</Button>}
    {error && <p role="alert">{error}</p>}
    <Dialog open={!!secret} onOpenChange={open => { if (!open) { setSecret(''); setError(''); } }}>
      <DialogContent onPointerDownOutside={e => e.preventDefault()} onEscapeKeyDown={e => e.preventDefault()}><DialogTitle>Your device password</DialogTitle>
        <DialogDescription>Copy this password now. It is shown once.</DialogDescription>{error && <p role="alert">{error}</p>}<code className="select-all">{secret}</code>
        <Button type="button" onClick={() => {
          if (!navigator.clipboard?.writeText) { setError('Select the password to copy it manually.'); return; }
          navigator.clipboard.writeText(secret).catch(() => setError('Select the password to copy it manually.'));
        }}>Copy password</Button>
      </DialogContent>
    </Dialog>{security.dialog}
  </section>;
}
