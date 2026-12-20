const shortened = new Set(['bit.ly','t.co','tinyurl.com','goo.gl','is.gd','ow.ly','buff.ly','shorturl.at']);
export function linkWarning(href: string, text: string) {
  let url: URL;
  try { url = new URL(href); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  const host = url.hostname.toLowerCase();
  const label = text.trim();
  let misleading = false;
  if (/^(?:https?:\/\/|www\.)/i.test(label)) {
    try {
      misleading = new URL(/^www\./i.test(label) ? 'https://' + label : label).hostname !== host;
    } catch { misleading = true; }
  }
  return url.protocol === 'http:' || !!url.username || !!url.password || misleading ||
    shortened.has(host) || /(^|\.)xn--|^\[|^\d+\./i.test(host) ? host : null;
}
