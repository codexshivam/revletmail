'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useSecurityRequest } from '@/components/webmail/use-security-request';
import { labels, type Scope } from '@/lib/mcp/scopes';

type Consent = { name: string; email: string; destination: string; scopes: Scope[] };

export default function Authorize() {
  const security = useSecurityRequest();
  const [request, setRequest] = useState<Consent>();
  const [allowSend, setAllowSend] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const endpoint = () => '/api/oauth/consent' + window.location.search;
  useEffect(() => {
    fetch(endpoint(), { cache: 'no-store' }).then(async res => {
      if (!res.ok) throw new Error();
      setRequest(await res.json());
    }).catch(() => setError('Access request unavailable. Check the client, requested permissions and organization policy.'));
  }, []);

  async function decide(accept: boolean) {
    setBusy(true);
    try {
      const res = await security.request(endpoint(), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accept, allowSend, email: request?.email }),
      });
      if (!res.ok) throw new Error();
      window.location.replace((await res.json()).location);
    } catch { setError('Could not complete verification. Try again.'); setBusy(false); }
  }
  return <main className="mx-auto max-w-lg px-4 py-16">
    <section className="space-y-5 rounded-xl border bg-card p-6 text-sm">
      <h1 className="text-2xl font-semibold">Connect to RevletMail</h1>
      {!request && !error && <p>Checking permissions…</p>}
      {request && <>
        <p className="break-all"><strong>{request.name}</strong> requests access to {request.email} for up to 30 days. It can renew access hourly until you revoke it in Settings → API &amp; MCP.</p>
        <p className="text-muted-foreground">The app can receive mailbox data allowed by these permissions. Its own data policy applies. The app name is unverified. Continue only if you trust this destination.</p>
        <code className="block break-all rounded-lg bg-muted p-3">{request.destination}</code>
        <ul className="list-inside list-disc space-y-2">{request.scopes.map(s => <li key={s}>{labels[s]}</li>)}</ul>
        {request.scopes.includes('mail:send') && <label className="flex gap-2">
          <input type="checkbox" checked={allowSend} onChange={e => setAllowSend(e.target.checked)} />
          Allow this app to send mail without further review.
        </label>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={() => decide(false)}>Cancel</Button>
          <Button disabled={busy || request.scopes.includes('mail:send') && !allowSend} onClick={() => decide(true)}>Allow access</Button>
        </div>
      </>}
      {error && <p role="alert">{error}</p>}
      {security.dialog}
    </section>
  </main>;
}
