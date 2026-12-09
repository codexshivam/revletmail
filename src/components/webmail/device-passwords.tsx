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
  const [isCreateConfirmOpen, setIsCreateConfirmOpen] = useState(false);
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
  return <section className="min-w-0 space-y-5">
    <div className="space-y-1.5">
      <h3 className="font-headline text-sm font-semibold text-foreground">App passwords</h3>
      <p className="break-words text-xs leading-relaxed text-muted-foreground">
        Use an app password instead of your regular login password when connecting third-party email apps such as Apple Mail, Microsoft Outlook, or Mozilla Thunderbird. Each app gets its own unique password, so you can disconnect a single device anytime without changing your main password.
      </p>
    </div>

    <div className="rounded-lg border border-border bg-muted p-3.5 space-y-3 text-xs">
      <div className="font-medium text-foreground">How to connect an email app</div>
      <ol className="list-decimal pl-4 space-y-1.5 text-muted-foreground leading-relaxed">
        <li>
          <span className="font-medium text-foreground">Create a password below</span> using a name you recognize (for example, <span className="text-foreground">Work MacBook</span> or <span className="text-foreground">Outlook Desktop</span>).
        </li>
        <li>
          <span className="font-medium text-foreground">Sign in to your mail app</span> with your full email address (<span className="font-medium text-foreground">{email}</span>) as the username and paste the generated app password.
        </li>
        <li>
          <span className="font-medium text-foreground">Use these server settings</span> if your app asks for manual setup (choose <span className="font-medium text-foreground">SSL/TLS</span> security and <span className="font-medium text-foreground">Normal password</span> authentication):
        </li>
      </ol>

      <dl className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3.5 border-t border-border">
        <div className="space-y-0.5">
          <dt className="text-muted-foreground">Incoming Mail · IMAP (SSL/TLS)</dt>
          <dd className="font-medium tabular-nums text-foreground">mx.revlet.me : 993</dd>
        </div>
        <div className="space-y-0.5">
          <dt className="text-muted-foreground">Incoming Mail · POP3 (SSL/TLS)</dt>
          <dd className="font-medium tabular-nums text-foreground">mx.revlet.me : 995</dd>
        </div>
        <div className="space-y-0.5">
          <dt className="text-muted-foreground">Outgoing Mail · SMTP (SSL/TLS)</dt>
          <dd className="font-medium tabular-nums text-foreground">mx.revlet.me : 465</dd>
        </div>
      </dl>
    </div>

    <div className="flex flex-wrap items-center gap-4 text-xs">
      {state && !state.blockedReason && (
        <a className="font-medium text-foreground underline underline-offset-4 hover:text-foreground/90" href="/api/auth/client-profile">
          Download Apple Mail profile
        </a>
      )}
      <a
        href="https://revlet.me/docs/mailconfiguration#app-passwords"
        target="_blank"
        rel="noopener noreferrer"
        className="font-medium text-foreground/90 underline underline-offset-4 hover:text-foreground"
      >
        Mail settings &amp; configuration guide
      </a>
    </div>

    {state?.blockedReason && (
      <p className="rounded-lg border border-border bg-muted px-3 py-2 text-xs text-foreground/90">{state.blockedReason}</p>
    )}
    <form className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]" onSubmit={e => { e.preventDefault(); if (!label.trim() || busy || !state || !!state.blockedReason) return; setIsCreateConfirmOpen(true); }}>
      <Input aria-label="Device name" placeholder="Device name (e.g. MacBook Mail, Outlook)" maxLength={80} value={label} onChange={e => setLabel(e.target.value)} className="h-9 text-xs" />
      <Button type="submit" size="sm" className="h-9 bg-primary hover:bg-primary/90 text-primary-foreground text-xs" disabled={!state || !!state.blockedReason || !label.trim() || busy}>Create password</Button>
    </form>
    {state?.devices && state.devices.length > 0 && (
      <div className="divide-y divide-border border-t border-border">
        {state.devices.map(device => <div key={device.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
          <span className="min-w-0 break-words font-medium text-foreground">{device.label} <span className="font-normal text-muted-foreground">· Created {new Date(device.createdAt).toLocaleDateString()}</span></span>
          <Button type="button" variant="outline" size="sm" className="h-8 text-xs" disabled={busy} onClick={() => change('DELETE', '?id=' + encodeURIComponent(device.id))}>Revoke</Button>
        </div>)}
      </div>
    )}
    {!!state?.devices?.length && <Button type="button" variant="outline" size="sm" className="h-8 text-xs text-red-700 border-red-200 hover:bg-red-50" disabled={busy} onClick={() => { if (window.confirm('Revoke every device password for this mailbox?')) void change('DELETE', '?all=1'); }}>Revoke all devices</Button>}
    {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    <Dialog open={!!secret} onOpenChange={open => { if (!open) { setSecret(''); setError(''); } }}>
      <DialogContent onPointerDownOutside={e => e.preventDefault()} onEscapeKeyDown={e => e.preventDefault()}><DialogTitle className="font-headline">Your app password</DialogTitle>
        <DialogDescription>Copy and paste this password into your mail app now. For your security, it is only shown once — if you lose it, revoke it and create a new one.</DialogDescription>{error && <p role="alert" className="text-xs text-red-600">{error}</p>}<div className="select-all rounded-md border border-border bg-muted px-3 py-2 text-xs font-medium tracking-wide text-foreground">{secret}</div>
        <Button type="button" className="bg-primary hover:bg-primary/90 text-primary-foreground" onClick={() => {
          if (!navigator.clipboard?.writeText) { setError('Select the password to copy it manually.'); return; }
          navigator.clipboard.writeText(secret).catch(() => setError('Select the password to copy it manually.'));
        }}>Copy password</Button>
      </DialogContent>
    </Dialog>
    <Dialog open={isCreateConfirmOpen} onOpenChange={setIsCreateConfirmOpen}>
      <DialogContent className="max-w-sm bg-card border border-border">
        <DialogTitle className="font-headline text-base font-semibold text-foreground">
          Create app password?
        </DialogTitle>
        <DialogDescription className="text-xs leading-relaxed text-muted-foreground">
          Create a new app password for <span className="font-medium text-foreground">{label.trim()}</span>? You will only be shown the password once after it is created.
        </DialogDescription>
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={() => setIsCreateConfirmOpen(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-8 bg-primary hover:bg-primary/90 text-primary-foreground text-xs"
            onClick={() => {
              setIsCreateConfirmOpen(false);
              void change('POST');
            }}
          >
            Create password
          </Button>
        </div>
      </DialogContent>
    </Dialog>{security.dialog}
  </section>;
}
