export function GET(request: Request) {
  const email = new URL(request.url).searchParams.get('emailaddress') ?? '';
  const domain = email.split('@')[1]?.toLowerCase() || 'revlet.me';
  if ((email && !/^[^@\s]+@[^@\s]+$/.test(email)) || !domain.includes('.') || domain.length > 253 || !domain.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return new Response(null, { status: 400 });
  const server = (tag: string, protocol: string, port: number) =>
    '<' + tag + ' type="' + protocol + '"><hostname>mx.revlet.me</hostname><port>' + port +
    '</port><socketType>SSL</socketType><username>%EMAILADDRESS%</username><authentication>password-cleartext</authentication></' + tag + '>';
  return new Response('<?xml version="1.0" encoding="UTF-8"?><clientConfig version="1.1"><emailProvider id="mail.revlet.me"><domain>' +
    domain + '</domain><displayName>RevletMail</displayName><displayShortName>RevletMail</displayShortName>' +
    server('incomingServer','imap',993) + server('incomingServer','pop3',995) + server('outgoingServer','smtp',465) +
    '</emailProvider></clientConfig>', { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}
