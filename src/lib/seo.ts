import type { Metadata } from 'next';

export const SITE_URL = 'https://mail.revlet.me';
export const CONSOLE_URL = 'https://app.revlet.me';
export const MARKETING_URL = 'https://revlet.me';
export const SITE_NAME = 'Revlet Mail';
export const ORG_NAME = 'Revlet Platform';
export const SITE_TITLE = 'Business Webmail | Revlet Mail';
export const SITE_DESCRIPTION =
  'Use Revlet Mail in your browser to send email from your domain, organize messages with filters and reply from shared team inboxes.';

export const PAGE_SEO = {
  login: {
    path: '/login',
    title: 'Sign In to Webmail | Revlet Mail',
    description:
      'Sign in to Revlet Mail with your work email address to read messages, reply from shared inboxes and manage your email in a browser.',
    label: 'Sign In to Webmail',
    ogHeadline: 'Open your work inbox',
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
          alt: socialTitle,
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
