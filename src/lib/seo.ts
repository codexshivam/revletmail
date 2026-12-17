import type { Metadata } from 'next';

export const SITE_URL = 'https://mail.revlet.me';
export const CONSOLE_URL = 'https://app.revlet.me';
export const MARKETING_URL = 'https://revlet.me';
export const SITE_NAME = 'RevletMail';
export const ORG_NAME = 'Revlet Platform';
export const SITE_TITLE = 'RevletMail | Custom Domain Business Email & Webmail';
export const SITE_DESCRIPTION =
  'RevletMail is fast, ad-free business webmail on your custom domain with shared team mailboxes, aliases, smart filters, and passkey security.';

/**
 * Benefit-led search and social copy for RevletMail (mail.revlet.me).
 * Titles stay concise (50–60 chars) and descriptions (~120–155 chars) so they
 * display cleanly in Google SERPs and link previews while tying to Revlet.
 */
export const PAGE_SEO = {
  login: {
    path: '/login',
    title: 'Sign In to RevletMail | Custom Domain Business Email',
    description:
      'Sign in to RevletMail for fast, ad-free custom domain business email with shared team inboxes, passkeys, and 2-Step Verification.',
    ogTitle: 'Sign in to RevletMail',
    ogDescription:
      'Fast, ad-free custom domain business webmail — powered by Revlet Platform.',
    ogEyebrow: 'RevletMail Sign In',
    ogHeadline: 'Business email on your own domain, built for focus.',
  },
  inbox: {
    title: 'Inbox | RevletMail',
    description:
      'Read, reply, and organize your custom domain business email in RevletMail.',
  },
  notFound: {
    title: 'Page Not Found | RevletMail',
    description: 'The RevletMail page you are looking for does not exist or has moved.',
  },
} as const;

interface PageMetadataOptions {
  title: string;
  description: string;
  path?: string;
  indexable?: boolean;
  ogTitle?: string;
  ogDescription?: string;
}

/**
 * Generates consistent Next.js metadata. Public landing/sign-in routes get
 * canonical URLs, Open Graph cards, X/Twitter cards, and rich snippet robots
 * directives. Authenticated inbox routes are strictly marked noindex, nofollow.
 */
export function buildPageMetadata({
  title,
  description,
  path,
  indexable = false,
  ogTitle,
  ogDescription,
}: PageMetadataOptions): Metadata {
  if (!indexable) {
    return {
      title: { absolute: title },
      description,
      robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
    };
  }

  const canonicalUrl = path ? `${SITE_URL}${path}` : SITE_URL;
  const socialTitle = ogTitle || title;
  const socialDescription = ogDescription || description;

  return {
    title: { absolute: title },
    description,
    alternates: {
      canonical: canonicalUrl,
      languages: {
        'en-US': canonicalUrl,
        'x-default': canonicalUrl,
      },
    },
    openGraph: {
      title: socialTitle,
      description: socialDescription,
      url: canonicalUrl,
      type: 'website',
      siteName: SITE_NAME,
      locale: 'en_US',
      images: [
        {
          url: `${canonicalUrl}/opengraph-image`,
          width: 1200,
          height: 630,
          alt: `${SITE_NAME} — ${socialTitle}`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      site: '@revletme',
      creator: '@revletme',
      title: socialTitle,
      description: socialDescription,
      images: [`${canonicalUrl}/twitter-image`],
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-image-preview': 'large',
        'max-snippet': -1,
        'max-video-preview': -1,
      },
    },
  };
}
