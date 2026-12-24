/**
 * Strict allowlist-based client-side HTML sanitizer.
 * Used for email export/print previews and signature previews to prevent XSS.
 */

export const FORBIDDEN_SUBTREE_TAGS = new Set([
  'script',
  'style',
  'svg',
  'math',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'meta',
  'base',
  'link',
  'noscript',
  'template',
  'title',
  'head',
]);

const ALLOWED_TAGS = new Set([
  'a',
  'abbr',
  'b',
  'blockquote',
  'br',
  'caption',
  'code',
  'col',
  'colgroup',
  'dd',
  'del',
  'details',
  'div',
  'dl',
  'dt',
  'em',
  'figcaption',
  'figure',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'i',
  'img',
  'ins',
  'kbd',
  'li',
  'mark',
  'ol',
  'p',
  'pre',
  'q',
  's',
  'small',
  'span',
  'strong',
  'sub',
  'summary',
  'sup',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'u',
  'ul',
]);

const GLOBAL_ALLOWED_ATTRS = new Set([
  'align',
  'alt',
  'bgcolor',
  'border',
  'cellpadding',
  'cellspacing',
  'colspan',
  'dir',
  'height',
  'hidden',
  'lang',
  'rowspan',
  'title',
  'valign',
  'width',
]);

const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=\s]+$/i;
const SAFE_COLOR_RE = /^(#[0-9a-f]{3,8}|[a-z]{1,24}|rgba?\([^)]+\))$/i;

export function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeUrlForCheck(raw: string): string {
  // Strip ASCII control chars and whitespace often used to obfuscate javascript: URLs
  return raw.replace(/[\u0000-\u0020\u007f]+/g, '').trim();
}

export function sanitizeUrl(raw: string, allowRasterDataImage = false): string | null {
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, '').trim();
  if (!cleaned) return null;

  const candidate = cleaned.startsWith('//') ? `https:${cleaned}` : cleaned;
  const normalized = normalizeUrlForCheck(candidate).toLowerCase();

  if (normalized.startsWith('#') || (normalized.startsWith('/') && !normalized.startsWith('//'))) {
    return candidate;
  }

  if (
    normalized.startsWith('http://') ||
    normalized.startsWith('https://') ||
    normalized.startsWith('mailto:') ||
    normalized.startsWith('tel:')
  ) {
    return candidate;
  }

  if (allowRasterDataImage && SAFE_DATA_IMAGE_RE.test(normalized)) {
    return candidate;
  }

  return null;
}

// Preserve inline layout used by newsletters and receipts inside the sandboxed reader.
const READING_STYLE_PROPERTIES = new Set([
  'background-color', 'border', 'border-bottom', 'border-collapse', 'border-color',
  'border-left', 'border-radius', 'border-right', 'border-spacing', 'border-style',
  'border-top', 'border-width', 'color', 'display', 'font-family', 'font-size', 'font-style',
  'font-weight', 'height', 'letter-spacing', 'line-height', 'margin', 'margin-bottom',
  'margin-left', 'margin-right', 'margin-top', 'max-height', 'max-width', 'min-height',
  'min-width', 'opacity', 'overflow', 'overflow-x', 'overflow-y', 'padding', 'padding-bottom',
  'padding-left', 'padding-right', 'padding-top', 'text-align', 'text-decoration',
  'vertical-align', 'visibility', 'white-space', 'width',
]);

export function sanitizeEmailHtml(
  rawHtml: string,
  options: { resolveBlockedImages?: boolean; preserveReadingStyles?: boolean; sandboxedDocument?: boolean; preserveInlineCid?: boolean; blockRemoteImages?: boolean } = {}
): string {
  if (!rawHtml) return '';
  if (typeof document === 'undefined') {
    return escapeHtmlText(rawHtml);
  }

  try {
    const template = document.createElement('template');
    template.innerHTML = rawHtml;
    const body = template.content;

    const sanitizeNode = (node: Node): void => {
      if (node.nodeType === Node.COMMENT_NODE) {
        node.parentNode?.removeChild(node);
        return;
      }

      if (node.nodeType !== Node.ELEMENT_NODE) {
        return;
      }

      const el = node as Element;
      const tag = el.tagName.toLowerCase();

      if (FORBIDDEN_SUBTREE_TAGS.has(tag)) {
        el.parentNode?.removeChild(el);
        return;
      }

      // Sanitize children first (copy array because collection mutates during removal/unwrap)
      Array.from(el.childNodes).forEach(sanitizeNode);

      if (!ALLOWED_TAGS.has(tag)) {
        const parent = el.parentNode;
        if (parent) {
          while (el.firstChild) {
            parent.insertBefore(el.firstChild, el);
          }
          parent.removeChild(el);
        }
        return;
      }

      if (tag === 'img' && options.resolveBlockedImages) {
        const blockedSrc = el.getAttribute('data-blocked-src');
        const currentSrc = el.getAttribute('src') || '';
        if (blockedSrc && (!currentSrc || currentSrc.startsWith('data:image/svg+xml'))) {
          el.setAttribute('src', blockedSrc);
        }
        if (el.getAttribute('loading') === 'lazy') {
          el.setAttribute('loading', 'eager');
        }
      }

      let blockedRemoteImage = false;
      // Filter attributes against strict allowlist
      Array.from(el.attributes).forEach((attr) => {
        const name = attr.name.toLowerCase();
        const val = attr.value;

        if (name === 'data-cid' && tag === 'img' && options.preserveInlineCid && /^[a-zA-Z0-9._@+-]{1,256}$/.test(val)) return;

        if (name === 'style' && options.preserveReadingStyles) {
          const style = (el as HTMLElement).style;
          const declarations = Array.from(style).flatMap((property) => {
            const value = style.getPropertyValue(property);
            return READING_STYLE_PROPERTIES.has(property) && !/url\s*\(|var\s*\(|expression\s*\(|image-set\s*\(|attr\s*\(|@import/i.test(value)
              ? [`${property}: ${value}`]
              : [];
          });
          if (declarations.length) el.setAttribute('style', declarations.join('; '));
          else el.removeAttribute('style');
          return;
        }

        if (name === 'href' && tag === 'a') {
          const safe = options.sandboxedDocument && val.startsWith('#') ? val : sanitizeUrl(val, false);
          if (safe) {
            el.setAttribute('href', safe);
          } else {
            el.removeAttribute(attr.name);
          }
          return;
        }

        if (name === 'target' && tag === 'a') {
          if (val === '_blank' || val === '_self') {
            el.setAttribute('target', val);
          } else {
            el.removeAttribute(attr.name);
          }
          return;
        }

        if (name === 'rel' && tag === 'a') {
          el.setAttribute('rel', 'noopener noreferrer');
          return;
        }

        if (name === 'src' && tag === 'img') {
          const safe = sanitizeUrl(val, true);
          const isRemoteHttp = Boolean(safe && /^https?:\/\//i.test(safe));
          const isAllowedImgSrc = Boolean(
            safe &&
              (isRemoteHttp ||
                SAFE_DATA_IMAGE_RE.test(safe.toLowerCase()) ||
                safe.startsWith('/api/mail/attachments?'))
          );
          if (isRemoteHttp && options.blockRemoteImages) {
            el.removeAttribute(attr.name);
            blockedRemoteImage = true;
          } else if (isAllowedImgSrc && safe) {
            el.setAttribute('src', safe);
          } else {
            el.removeAttribute(attr.name);
          }
          return;
        }

        if (name === 'loading' && tag === 'img') {
          el.setAttribute('loading', val === 'lazy' ? 'lazy' : 'eager');
          return;
        }

        if (name === 'bgcolor') {
          if (!SAFE_COLOR_RE.test(val.trim())) {
            el.removeAttribute(attr.name);
          }
          return;
        }

        if (!GLOBAL_ALLOWED_ATTRS.has(name) && !(options.sandboxedDocument && (name === 'class' || name === 'id'))) {
          el.removeAttribute(attr.name);
        }
      });

      if (blockedRemoteImage) el.setAttribute('data-revlet-remote-image', 'blocked');
      if (tag === 'a' && el.getAttribute('target') === '_blank') {
        el.setAttribute('rel', 'noopener noreferrer');
      }
    };

    Array.from(body.childNodes).forEach(sanitizeNode);
    return template.innerHTML;
  } catch {
    return escapeHtmlText(rawHtml);
  }
}
