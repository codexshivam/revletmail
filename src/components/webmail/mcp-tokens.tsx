'use client';

import { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { defaults, labels, scopes, type Scope } from '@/lib/mcp/scopes';
import { useSecurityRequest } from './use-security-request';

const path = '/api/mail/settings/mcp-tokens';
type Token = { id: string; name: string; scopes: Scope[]; expiresAt: number | null };
type State = { policy: 'allow' | 'draft-only' | 'disabled'; tokens: Token[] };

export function McpTokens() {
  const security = useSecurityRequest();
  const [data, setData] = useState<State>();
  const [name, setName] = useState('');
  const [days, setDays] = useState('90');
  const [chosen, setChosen] = useState<Scope[]>(defaults);
  const [secret, setSecret] = useState<{ id: string; token: string }>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const load = useCallback(async () => {
    try {
      const response = await fetch(path, { cache: 'no-store' });
      if (!response.ok) throw new Error();
      const state: State = await response.json();
      setData(state);
      if (state.policy !== 'allow') setChosen(list => list.filter(scope => !['mail:send', 'mail:write'].includes(scope)));
    } catch { setStatus('Could not load mailbox access. Try again.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function change(id?: string) {
    setBusy(true);
    setStatus('');
    try {
      const response = id ? await fetch(path + '?id=' + encodeURIComponent(id), { method: 'DELETE' })
        : await security.request(path, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: name.trim(), days: days ? Number(days) : null, scopes: chosen, allowSend: chosen.includes('mail:send') }),
        });
      if (!response.ok) {
        setStatus(response.status === 409 ? 'Revoke an existing token before creating another.' :
          response.status === 403 ? 'Check your verification and organization policy.' : 'Could not update access. Try again.');
        return;
      }
      if (id) {
        if (secret?.id === id) setSecret(undefined);
        setStatus('Token revoked.');
      } else {
        setSecret(await response.json());
        setName('');
        setChosen(defaults);
      }
      await load();
    } catch { setStatus('Could not update access. Refresh to verify your tokens.'); }
    finally { setBusy(false); }
  }

  async function copy(mode: 'token' | 'HTTP' | 'stdio') {
    if (!secret) return;
    const config = mode === 'HTTP'
      ? { url: 'https://mail.revlet.me/api/mcp', headers: { Authorization: 'Bearer ' + secret.token } }
      : { command: 'npx', args: ['-y', '@revlet/mail-mcp'], env: { REVLETMAIL_API_TOKEN: secret.token } };
    try {
      await navigator.clipboard.writeText(mode === 'token' ? secret.token : JSON.stringify({ mcpServers: { revletmail: config } }, null, 2));
      setStatus(mode === 'token' ? 'Token copied.' : mode + ' configuration copied.');
    } catch { setStatus('Clipboard unavailable. Select the token to copy it manually.'); }
  }

  return <div className="space-y-5">
    <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-6">
      <h2 className="flex items-center gap-2 text-base font-semibold"><KeyRound className="size-4" /> API &amp; MCP</h2>
      <p className="text-muted-foreground">Connect an assistant to this mailbox. Use OAuth at <code className="break-all text-xs">https://mail.revlet.me/api/mcp</code> or create a personal token. <a href="https://revlet.me/docs/mail-mcp/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-foreground">Read setup guide</a>.</p>
      {!data && (status ? <Button variant="outline" onClick={() => load()}>Retry</Button> : <p>Checking access…</p>)}
      {data?.policy === 'disabled' && <p>Your administrator has disabled MCP access. You can still revoke tokens below.</p>}
      {data?.policy === 'draft-only' && <p>Draft-Only is active. Your organization blocks sending, scheduling and mailbox changes.</p>}
      {secret ? <div className="space-y-3 rounded-lg border p-4">
        <p className="font-medium">Save your token now. It will only appear once.</p>
        <p className="text-muted-foreground">Each configuration contains this secret. Store it privately.</p>
        <Input aria-label="New token" readOnly value={secret.token} onFocus={event => event.target.select()} className="font-mono" />
        <div className="flex flex-wrap gap-2">
          {(['token', 'HTTP', 'stdio'] as const).map(mode => <Button type="button" key={mode} variant="outline" size="sm" onClick={() => copy(mode)}>
            <Copy className="size-4" />Copy {mode}{mode !== 'token' && ' config'}</Button>)}
          <Button size="sm" onClick={() => { setSecret(undefined); setStatus(''); }}>Done</Button>
        </div>
      </div> : data && data.policy !== 'disabled' && <form className="space-y-4" onSubmit={event => { event.preventDefault(); void change(); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2 font-medium">Token name
            <Input required maxLength={80} placeholder="e.g. Desktop assistant" value={name} onChange={event => setName(event.target.value)} />
          </label>
          <label className="space-y-2 font-medium">Expires after
            <select className="block min-h-control w-full rounded-control border bg-background px-3" value={days} onChange={event => setDays(event.target.value)}>
              {['30', '90', '365', ''].map(value => <option key={value} value={value}>{value ? value + ' days' : 'Never'}</option>)}
            </select>
          </label>
        </div>
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 font-medium">Permissions</legend>
          {scopes.map(scope => <label key={scope} className="flex items-start gap-2 has-[:disabled]:opacity-50">
            <input type="checkbox" className="mt-1 accent-foreground" checked={chosen.includes(scope)}
              disabled={data.policy !== 'allow' && ['mail:send', 'mail:write'].includes(scope)}
              onChange={event => setChosen(event.target.checked ? [...chosen, scope] : chosen.filter(s => s !== scope))} />
            <span>{labels[scope]}<code className="block text-xs text-muted-foreground">{scope}</code></span>
          </label>)}
        </fieldset>
        {chosen.includes('mail:send') && <p className="font-medium">This token can send mail without a separate review in RevletMail.</p>}
        <Button type="submit" disabled={busy || !chosen.length || !name.trim()}>Create token</Button>
      </form>}
      <p role="status">{status}</p>
    </section>
    {data && <section className="divide-y rounded-xl border bg-card">
      <h3 className="p-4 font-semibold">Active credentials ({data.tokens.length})</h3>
      {!data.tokens.length && <p className="p-4 text-muted-foreground">No active tokens or OAuth connections.</p>}
      {data.tokens.map(t => <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0 space-y-1 break-words">
          <p className="font-medium">{t.name}</p>
          <p className="font-mono text-xs text-muted-foreground">{t.scopes.join(' · ')}</p>
          <p className="text-xs text-muted-foreground">{t.expiresAt ? 'Expires ' + new Date(t.expiresAt).toLocaleString() : 'No expiry'}</p>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={busy} aria-label={'Revoke ' + t.name} onClick={() => change(t.id)}>Revoke</Button>
      </div>)}
    </section>}
    {security.dialog}
  </div>;
}
