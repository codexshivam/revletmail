export async function mailSecurityState(body: Record<string, unknown>) {
  const url = (process.env.REVLET_CONTROL_PLANE_URL || 'https://app.revlet.me').replace(/\/$/, '');
  const secret = process.env.REVLET_MAIL_INTERNAL_SECRET?.trim();
  if (!secret) throw new Error('Mail security service unavailable.');
  const response = await fetch(`${url}/api/mail/v1/security-state`, {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(8000), headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error('Mail security service unavailable.');
  return response.json();
}
