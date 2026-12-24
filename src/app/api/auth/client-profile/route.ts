import { createHash, randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { requireLiveMailSession } from '@/lib/live-mail-session';

export async function GET(req: NextRequest) {
  const auth = await requireLiveMailSession(req);
  if (!auth.ok) return auth.response;
  const account = createHash('sha256').update(JSON.stringify([auth.session.orgId,auth.session.userId])).digest('hex');
  const email = auth.session.email.replace(/[\x00-\x1f\x7f]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const base = (type: string, id: string) => '<key>PayloadType</key><string>' + type +
    '</string><key>PayloadVersion</key><integer>1</integer><key>PayloadIdentifier</key><string>me.revlet.mail.' + account + '.' + id +
    '</string><key>PayloadUUID</key><string>' + randomUUID() + '</string><key>PayloadDisplayName</key><string>RevletMail</string>';
  const server = (side: string, port: number) => '<key>' + side + 'MailServerHostName</key><string>mx.revlet.me</string><key>' + side +
    'MailServerPortNumber</key><integer>' + port + '</integer><key>' + side + 'MailServerUseSSL</key><true/><key>' + side +
    'MailServerAuthentication</key><string>EmailAuthPassword</string><key>' + side + 'MailServerUsername</key><string>' + email + '</string>';
  return new Response('<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict>' + base('Configuration','profile') +
    '<key>PayloadContent</key><array><dict>' + base('com.apple.mail.managed','imap') +
    '<key>EmailAccountType</key><string>EmailTypeIMAP</string><key>EmailAddress</key><string>' + email + '</string>' +
    server('Incoming',993) + server('Outgoing',465) + '<key>OutgoingPasswordSameAsIncomingPassword</key><true/></dict></array></dict></plist>',
    { headers: { 'Content-Type': 'application/x-apple-aspen-config', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'attachment; filename="RevletMail.mobileconfig"', 'Cache-Control': 'private, no-store' } });
}
