"use client";

import React, { useState, useEffect, useRef } from 'react';
import { inspectRemoteImages } from '@/lib/email-parsers';
import { Button } from '@/components/ui/button';
import { ShieldAlert, Image as ImageIcon } from 'lucide-react';

interface SandboxedEmailBodyProps {
  html: string;
  text?: string;
}

export function SandboxedEmailBody({ html, text }: SandboxedEmailBodyProps) {
  const [allowRemoteImages, setAllowRemoteImages] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [iframeHeight, setIframeHeight] = useState<number>(300);

  const { hasRemoteImages, blockedHtml } = React.useMemo(() => {
    return inspectRemoteImages(html);
  }, [html]);

  const activeHtml = React.useMemo(() => {
    if (!html && text) {
      return `<pre style="font-family: inherit; font-size: 14px; line-height: 1.6; white-space: pre-wrap; color: #1e293b; margin: 0;">${text}</pre>`;
    }
    return allowRemoteImages || !hasRemoteImages ? html : blockedHtml;
  }, [html, text, allowRemoteImages, hasRemoteImages, blockedHtml]);

  // Adjust iframe height when content loads
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;

    const updateHeight = () => {
      try {
        const doc = iframe.contentDocument || iframe.contentWindow?.document;
        if (doc && doc.body) {
          const scrollH = doc.body.scrollHeight || doc.documentElement.scrollHeight;
          if (scrollH > 50) {
            setIframeHeight(Math.max(scrollH + 32, 200));
          }
        }
      } catch {
        // Sandboxed cross-origin safe fallback
      }
    };

    // Construct sandboxed document
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(`
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8" />
            <meta name="viewport" content="width=device-width, initial-scale=1" />
            <style>
              body {
                margin: 0;
                padding: 16px;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
                font-size: 14px;
                line-height: 1.6;
                color: #0f172a;
                background: #ffffff;
                word-break: break-word;
                overflow-wrap: break-word;
              }
              a {
                color: #2563eb;
                text-decoration: underline;
              }
              img {
                max-width: 100%;
                height: auto;
              }
              pre, code {
                white-space: pre-wrap;
              }
              table {
                max-width: 100% !important;
              }
            </style>
          </head>
          <body>
            ${activeHtml}
          </body>
        </html>
      `);
      doc.close();

      const timer = setTimeout(updateHeight, 150);
      return () => clearTimeout(timer);
    }
  }, [activeHtml]);

  return (
    <div className="w-full flex flex-col space-y-3">
      {hasRemoteImages && !allowRemoteImages && (
        <div className="flex items-center justify-between px-3.5 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
          <div className="flex items-center space-x-2">
            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Remote images are blocked to protect your privacy and prevent tracking pixels.
            </span>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setAllowRemoteImages(true)}
            className="h-7 text-xs bg-white hover:bg-amber-100 border-amber-300 text-amber-900 ml-3"
          >
            <ImageIcon className="w-3.5 h-3.5 mr-1 text-amber-600" />
            Load images
          </Button>
        </div>
      )}

      <iframe
        ref={iframeRef}
        title="Email content preview"
        sandbox="allow-popups allow-popups-to-escape-sandbox"
        className="w-full border-0 rounded-lg overflow-hidden transition-all duration-150"
        style={{ height: `${iframeHeight}px`, minHeight: '200px' }}
      />
    </div>
  );
}
