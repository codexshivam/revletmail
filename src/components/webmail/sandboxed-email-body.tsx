"use client";

import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { JmapAttachment } from '@/types/schema';
import { linkWarning } from '@/lib/link-safety';
import { sanitizeEmailHtml } from '@/lib/html-sanitizer';

interface SandboxedEmailBodyProps {
  html: string;
  text?: string;
  compact?: boolean;
  attachments?: JmapAttachment[];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function splitQuotedContent(
  rawHtml: string,
  rawText?: string
): { mainHtml: string; quotedHtml: string } {
  const trimmedHtml = (rawHtml || '').trim();

  if (trimmedHtml) {
    // 1. Standard Gmail / modern client quote blocks
    const gmailExtraIdx = trimmedHtml.search(/<div[^>]*class=["'][^"']*gmail_extra[^"']*["'][^>]*>/i);
    if (gmailExtraIdx > 0) {
      return {
        mainHtml: trimmedHtml.slice(0, gmailExtraIdx).trim(),
        quotedHtml: trimmedHtml.slice(gmailExtraIdx).trim(),
      };
    }

    const gmailQuoteDivIdx = trimmedHtml.search(/<div[^>]*class=["'][^"']*gmail_quote[^"']*["'][^>]*>/i);
    if (gmailQuoteDivIdx > 0) {
      return {
        mainHtml: trimmedHtml.slice(0, gmailQuoteDivIdx).trim(),
        quotedHtml: trimmedHtml.slice(gmailQuoteDivIdx).trim(),
      };
    }

    const blockquoteIdx = trimmedHtml.search(/<blockquote[^>]*(?:class=["'][^"']*gmail_quote[^"']*["']|type=["']cite["'])[^>]*>/i);
    if (blockquoteIdx > 0) {
      // Also capture preceding "On ... wrote:" line if inside a nearby <div class="gmail_attr">
      const attrIdx = trimmedHtml.slice(0, blockquoteIdx).search(/<div[^>]*class=["'][^"']*gmail_attr[^"']*["'][^>]*>[^<]*<\/div>\s*$/i);
      const cutIdx = attrIdx > 0 ? attrIdx : blockquoteIdx;
      return {
        mainHtml: trimmedHtml.slice(0, cutIdx).trim(),
        quotedHtml: trimmedHtml.slice(cutIdx).trim(),
      };
    }

    const outlookReplyIdx = trimmedHtml.search(/<div[^>]*id=["']divRplyFwdMsg["'][^>]*>/i);
    if (outlookReplyIdx > 0) {
      return {
        mainHtml: trimmedHtml.slice(0, outlookReplyIdx).trim(),
        quotedHtml: trimmedHtml.slice(outlookReplyIdx).trim(),
      };
    }
  }

  // 2. Plain-text fallback or plain-text-wrapped-in-div splitting
  const sourceText = (rawText || '').trim();
  if (!trimmedHtml && sourceText) {
    const quoteMatch = sourceText.match(
      /(?:^|\r?\n\r?\n)(On\s+.+?\s+wrote:\r?\n[\s\S]*|-----Original Message-----[\s\S]*|---------- Forwarded message ---------[\s\S]*)$/i
    );
    if (quoteMatch && typeof quoteMatch.index === 'number' && quoteMatch.index > 0) {
      const mainPart = sourceText.slice(0, quoteMatch.index).trimEnd();
      const quotedPart = (quoteMatch[1] || quoteMatch[0]).trim();
      if (mainPart) {
        return {
          mainHtml: `<div style="white-space: pre-wrap; font-family: inherit;">${escapeHtml(mainPart)}</div>`,
          quotedHtml: `<blockquote style="margin: 0; padding-left: 12px; border-left: 2px solid #cbd5e1; color: #475569; white-space: pre-wrap;">${escapeHtml(quotedPart)}</blockquote>`,
        };
      }
    }
  }

  if (!trimmedHtml && sourceText) {
    return {
      mainHtml: `<div style="white-space: pre-wrap; font-family: inherit;">${escapeHtml(sourceText)}</div>`,
      quotedHtml: '',
    };
  }

  return { mainHtml: trimmedHtml, quotedHtml: '' };
}

export function SandboxedEmailBody({
  html,
  text,
  compact = false,
  attachments = [],
}: SandboxedEmailBodyProps) {
  const [showTrimmedContent, setShowTrimmedContent] = useState(false);
  const [imagePermissionSource, setImagePermissionSource] = useState<string | null>(null);
  const showRemoteImages = imagePermissionSource === html;
  const [iframeHeight, setIframeHeight] = useState<number>(compact ? 96 : 160);
  const [isFrameReady, setIsFrameReady] = useState(false);
  const quoteId = React.useId();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const { mainHtml, quotedHtml } = useMemo(
    () => splitQuotedContent(html, text),
    [html, text]
  );

  const combinedSourceHtml = useMemo(() => {
    let raw = quotedHtml && showTrimmedContent
      ? `${mainHtml}<div style="margin-top: 14px; padding-top: 10px; border-top: 1px dashed #e2e8f0;">${quotedHtml}</div>`
      : mainHtml;

    if (!raw) return raw;

    // Normalize protocol-relative image/background URLs (//cdn.example.com/...) so they resolve inside about:srcdoc
    raw = raw.replace(/(src|background)=(["'])\/\//gi, '$1=$2https://');
    raw = raw.replace(/url\(\s*(["']?)\/\//gi, 'url($1https://');

    // Resolve cid: inline MIME images (quoted or unquoted) to authenticated blob download URLs
    if (attachments.length > 0 && /cid:/i.test(raw)) {
      const resolveCidUrl = (cidRaw: string): string | null => {
        let decoded = cidRaw;
        try { decoded = decodeURIComponent(cidRaw); } catch {}
        const cleanCid = decoded.trim().replace(/^<|>$/g, '').trim().toLowerCase();
        const match = attachments.find(
          (att) => att.cid && att.cid.trim().replace(/^<|>$/g, '').trim().toLowerCase() === cleanCid
        );
        if (!match) return null;
        if (!match.sourceMessageId) return null;
        return `/api/mail/attachments?messageId=${encodeURIComponent(match.sourceMessageId)}&blobId=${encodeURIComponent(match.blobId)}&name=${encodeURIComponent(match.name)}&inline=1`;
      };

      raw = raw.replace(/(src|background)=(["'])cid:([^"']+)\2/gi, (full, attr, quote, cidRaw) => {
        const url = resolveCidUrl(cidRaw);
        return url ? `${attr}=${quote}${url}${quote}` : full;
      });

      raw = raw.replace(/(src|background)=cid:([^\s>]+)/gi, (full, attr, cidRaw) => {
        const url = resolveCidUrl(cidRaw);
        return url ? `${attr}="${url}"` : full;
      });
    }

    return raw;
  }, [mainHtml, quotedHtml, showTrimmedContent, attachments]);

  const activeHtml = useMemo(() => {
    const sanitized = sanitizeEmailHtml(combinedSourceHtml, {
      preserveReadingStyles: true,
      sandboxedDocument: true,
      resolveBlockedImages: false,
      blockRemoteImages: !showRemoteImages,
    });
    if (sanitized.trim()) return sanitized;
    if (text?.trim()) return `<div style="white-space: pre-wrap">${escapeHtml(text)}</div>`;
    return '';
  }, [combinedSourceHtml, showRemoteImages, text]);
  const hasBlockedImages = /<img\b[^>]*\sdata-revlet-remote-image="blocked"/i.test(activeHtml);

  const srcDocContent = useMemo(() => {
    return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="referrer" content="no-referrer" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:${showRemoteImages ? ' https:' : ''}; style-src 'unsafe-inline'; form-action 'none'">
    <base target="_blank" />
    <style>
      *, *:before, *:after { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        background: #ffffff;
        overflow-x: auto;
      }
      body {
        padding: 4px 2px 8px;
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 14px;
        line-height: 1.6;
        color: #0f172a;
        word-break: break-word;
        overflow-wrap: anywhere;
      }
      p {
        margin: 0 0 10px 0;
      }
      p:last-child {
        margin-bottom: 0;
      }
      h1, h2, h3, h4 {
        margin: 14px 0 6px 0;
        line-height: 1.3;
      }
      ul, ol {
        margin: 8px 0;
        padding-left: 24px;
      }
      li {
        margin: 2px 0;
      }
      hr {
        border: 0;
        border-top: 1px solid #e2e8f0;
        margin: 14px 0;
      }
      a {
        color: #2563eb;
        text-decoration: underline;
      }
      .email-header a,
      .email-header a:link,
      .email-header a:visited {
        color: #ffffff !important;
        text-decoration: none !important;
      }
      img {
        max-width: 100% !important;
        height: auto !important;
      }
      blockquote {
        margin: 8px 0 0 0;
        padding-left: 12px;
        border-left: 2px solid #cbd5e1;
        color: #475569;
      }
      .gmail_attr {
        font-size: 13px;
        color: #64748b;
        margin-bottom: 4px;
      }
      pre, code {
        white-space: pre-wrap;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 13px;
      }
      table {
        max-width: 100% !important;
        border-collapse: collapse;
      }
    </style>
  </head>
  <body>
    ${activeHtml || '<p style="color:#52525b">This message has no body text.</p>'}
  </body>
</html>`;
  }, [activeHtml, showRemoteImages]);

  const resizeObserverRef = useRef<ResizeObserver | null>(null);

  const syncHeight = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    try {
      const doc = iframe.contentDocument;
      if (doc && doc.body) {
        const measure = () => {
          if (!doc.body) return;
          const nextHeight = Math.max(doc.body.offsetHeight, doc.body.scrollHeight, 32);
          setIframeHeight(nextHeight + 2);
        };
        measure();
        setIsFrameReady(true);
        if (resizeObserverRef.current) {
          resizeObserverRef.current.disconnect();
        }
        if (typeof ResizeObserver !== 'undefined') {
          const ro = new ResizeObserver(measure);
          ro.observe(doc.body);
          resizeObserverRef.current = ro;
        }
        const links = doc.querySelectorAll('a');
        links.forEach((link) => {
          const href = (link.getAttribute('href') || '').trim();
          if (/^\s*javascript:/i.test(href)) {
            link.removeAttribute('href');
          } else if (href.startsWith('#')) {
            link.setAttribute('target', '_self');
          } else {
            link.setAttribute('target', '_blank');
            link.setAttribute('rel', 'noopener noreferrer');
            const warning = linkWarning(href, link.textContent || '');
            if (warning) {
              const confirmLink = (event: MouseEvent) => {
                if (!window.confirm(`Check this destination before continuing. Open ${warning}?`)) {
                  event.preventDefault();
                }
              };
              link.onclick = confirmLink;
              link.onauxclick = confirmLink;
            }
          }
        });
        const imgs = doc.querySelectorAll('img');
        imgs.forEach((img) => {
          img.referrerPolicy = 'no-referrer';
          if (img.getAttribute('loading') === 'lazy') {
            img.setAttribute('loading', 'eager');
          }
          if (!img.complete) {
            img.addEventListener('load', measure, { once: true });
            img.addEventListener('error', measure, { once: true });
          }
        });
      }
    } catch {
      // Fallback if cross-origin
      setIsFrameReady(true);
    }
  }, []);

  useEffect(() => {
    return () => {
      resizeObserverRef.current?.disconnect();
    };
  }, []);

  useEffect(() => {
    setIsFrameReady(false);
    const t = setTimeout(() => {
      syncHeight();
      setIsFrameReady(true);
    }, 60);
    return () => clearTimeout(t);
  }, [srcDocContent, syncHeight]);

  return (
    <div className="w-full flex flex-col space-y-2.5">
      {(hasBlockedImages || showRemoteImages) && (
        <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span>{showRemoteImages ? 'External images may tell the sender you opened this message.' : 'External images are blocked to protect your privacy.'}</span>
          <button
            type="button"
            aria-controls={quoteId}
            onClick={() => setImagePermissionSource(showRemoteImages ? null : html)}
            className="min-h-10 rounded px-1 font-medium text-primary underline focus-visible:outline focus-visible:outline-2"
          >
            {showRemoteImages ? 'Hide external images' : 'Show external images'}
          </button>
        </div>
      )}
      <iframe
        ref={iframeRef}
        onLoad={syncHeight}
        srcDoc={srcDocContent}
        id={quoteId}
        title="Message body"
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        style={{ height: `${iframeHeight}px` }}
        className={`block w-full border-0 bg-card transition-opacity duration-200 ease-out ${isFrameReady ? 'opacity-100' : 'opacity-0'}`}
      />

      {quotedHtml && (
        <div className="pt-0.5">
          <button
            type="button"
            onClick={() => setShowTrimmedContent((prev) => !prev)}
            aria-expanded={showTrimmedContent}
            aria-controls={quoteId}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-foreground/90 hover:bg-muted"
          >
            <MoreHorizontal className="w-3.5 h-3.5" />
            <span>{showTrimmedContent ? 'Hide quoted text' : 'Show quoted text'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
