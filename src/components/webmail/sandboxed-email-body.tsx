"use client";

import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import { inspectRemoteImages } from '@/lib/email-parsers';
import { Button } from '@/components/ui/button';
import { ShieldAlert, Image as ImageIcon, MoreHorizontal, CheckCircle2 } from 'lucide-react';
import { JmapAttachment } from '@/types/schema';

interface SandboxedEmailBodyProps {
  html: string;
  text?: string;
  compact?: boolean;
  attachments?: JmapAttachment[];
  senderEmail?: string;
  isTrustedSender?: boolean;
  onTrustSender?: (email: string) => void;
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
  if (sourceText) {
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
  senderEmail,
  isTrustedSender = false,
  onTrustSender,
}: SandboxedEmailBodyProps) {
  const [allowRemoteImages, setAllowRemoteImages] = useState(isTrustedSender);
  const [showTrimmedContent, setShowTrimmedContent] = useState(false);
  const [iframeHeight, setIframeHeight] = useState<number>(compact ? 120 : 200);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    setAllowRemoteImages(Boolean(isTrustedSender));
  }, [isTrustedSender, senderEmail, html]);

  const { mainHtml, quotedHtml } = useMemo(
    () => splitQuotedContent(html, text),
    [html, text]
  );

  const combinedSourceHtml = useMemo(() => {
    let raw = quotedHtml && showTrimmedContent
      ? `${mainHtml}<div style="margin-top: 14px; padding-top: 10px; border-top: 1px dashed #e2e8f0;">${quotedHtml}</div>`
      : mainHtml;

    // Resolve cid: inline MIME images to authenticated blob download URLs
    if (raw && attachments.length > 0 && /cid:/i.test(raw)) {
      raw = raw.replace(/src=(["'])cid:([^"']+)\1/gi, (full, quote, cidRaw) => {
        const cleanCid = cidRaw.replace(/^<|>$/g, '').toLowerCase();
        const match = attachments.find(
          (att) => att.cid && att.cid.replace(/^<|>$/g, '').toLowerCase() === cleanCid
        );
        if (!match) return full;
        const url = `/api/mail/attachments?blobId=${encodeURIComponent(match.blobId)}&name=${encodeURIComponent(match.name)}&type=${encodeURIComponent(match.type)}&inline=1`;
        return `src=${quote}${url}${quote}`;
      });
    }
    return raw;
  }, [mainHtml, quotedHtml, showTrimmedContent, attachments]);

  const { hasRemoteImages, blockedHtml } = useMemo(() => {
    return inspectRemoteImages(combinedSourceHtml);
  }, [combinedSourceHtml]);

  const activeHtml = useMemo(() => {
    if (!combinedSourceHtml && text) {
      return `<pre style="font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; font-size: 14px; line-height: 1.6; white-space: pre-wrap; color: #0f172a; margin: 0;">${escapeHtml(text)}</pre>`;
    }
    return allowRemoteImages || !hasRemoteImages ? combinedSourceHtml : blockedHtml;
  }, [combinedSourceHtml, text, allowRemoteImages, hasRemoteImages, blockedHtml]);

  const srcDocContent = useMemo(() => {
    return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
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
        padding: 4px 2px 10px 2px;
        font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 14px;
        line-height: 1.6;
        color: #0f172a;
        word-break: break-word;
        overflow-wrap: break-word;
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
        max-width: 100%;
        height: auto;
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
        border-collapse: collapse;
      }
    </style>
  </head>
  <body>
    ${activeHtml || '<span style="color:#94a3b8;font-style:italic;">(No message body)</span>'}
  </body>
</html>`;
  }, [activeHtml]);

  const resizeObserverRef = useRef<ResizeObserver | null>(null);

  const syncHeight = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    try {
      const doc = iframe.contentDocument;
      if (doc && doc.body) {
        const measure = () => {
          if (!doc.body) return;
          const nextHeight = Math.max(
            doc.documentElement?.scrollHeight || 0,
            doc.body.scrollHeight || 0,
            64
          );
          setIframeHeight(Math.min(nextHeight + 8, 8000));
        };
        measure();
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
          } else {
            link.setAttribute('target', '_blank');
            link.setAttribute('rel', 'noopener noreferrer');
          }
        });
        const imgs = doc.querySelectorAll('img');
        imgs.forEach((img) => {
          if (!img.complete) {
            img.addEventListener('load', measure, { once: true });
            img.addEventListener('error', measure, { once: true });
          }
        });
      }
    } catch {
      // Fallback if cross-origin
    }
  }, []);

  useEffect(() => {
    return () => {
      resizeObserverRef.current?.disconnect();
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(syncHeight, 60);
    return () => clearTimeout(t);
  }, [srcDocContent, syncHeight]);

  return (
    <div className="w-full flex flex-col space-y-2.5">
      {hasRemoteImages && !allowRemoteImages && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 text-xs">
          <div className="flex items-center space-x-2">
            <ShieldAlert className="w-4 h-4 text-zinc-900 shrink-0" />
            <span>
              Remote images are blocked to protect your privacy and prevent tracking pixels.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setAllowRemoteImages(true)}
              className="h-7 text-xs bg-white hover:bg-slate-100 border-slate-300 text-slate-900"
            >
              <ImageIcon className="w-3.5 h-3.5 mr-1 text-zinc-900" />
              Load images
            </Button>
            {senderEmail && onTrustSender && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setAllowRemoteImages(true);
                  onTrustSender(senderEmail);
                }}
                className="h-7 text-xs bg-white hover:bg-slate-100 border-slate-300 text-slate-900"
              >
                <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                Always trust sender
              </Button>
            )}
          </div>
        </div>
      )}

      <iframe
        ref={iframeRef}
        onLoad={syncHeight}
        srcDoc={srcDocContent}
        title="Email content preview"
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        style={{ height: `${iframeHeight}px` }}
        className="w-full border-0 rounded-md bg-white transition-[height] duration-150"
      />

      {quotedHtml && (
        <div className="pt-0.5">
          <button
            type="button"
            onClick={() => setShowTrimmedContent((prev) => !prev)}
            title={showTrimmedContent ? 'Hide trimmed content' : 'Show trimmed content'}
            aria-label={showTrimmedContent ? 'Hide trimmed content' : 'Show trimmed content'}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-500 hover:text-slate-800 text-[11px] font-medium transition-colors"
          >
            <MoreHorizontal className="w-3.5 h-3.5" />
            <span>{showTrimmedContent ? 'Hide trimmed content' : 'Show trimmed content'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
