import type { Metadata, Viewport } from 'next';
import { Inter, Space_Grotesk } from 'next/font/google';
import './globals.css';
import { RevletMailProvider } from '@/context/revlet-mail-context';
import { RevletMailTelemetryProvider } from '@/lib/firebase-telemetry';
import { Toaster } from '@/components/ui/toaster';
import { JsonLd } from '@/components/seo/json-ld';
import {
  SITE_URL,
  CONSOLE_URL,
  MARKETING_URL,
  SITE_NAME,
  ORG_NAME,
  SITE_TITLE,
  SITE_DESCRIPTION,
  PAGE_SEO,
} from '@/lib/seo';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-space-grotesk',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#09090b',
  colorScheme: 'light',
};

const googleSiteVerification = process.env.GOOGLE_SITE_VERIFICATION?.trim();

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_TITLE,
    template: `%s | ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [
    'RevletMail',
    'Revlet Mail',
    'Revlet',
    'business email',
    'custom domain webmail',
    'professional team email',
    'email aliases and groups',
    'secure business inbox',
    'passkey email sign in',
  ],
  authors: [
    { name: ORG_NAME, url: MARKETING_URL },
    { name: 'Shivam Yadav', url: `${MARKETING_URL}/about/` },
  ],
  creator: ORG_NAME,
  publisher: ORG_NAME,
  manifest: '/manifest.json',
  formatDetection: { telephone: false, email: false, address: false },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon-48x48.png', type: 'image/png', sizes: '48x48' },
      { url: '/favicon-192x192.png', type: 'image/png', sizes: '192x192' },
      { url: '/favicon-512x512.png', type: 'image/png', sizes: '512x512' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  openGraph: {
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    type: 'website',
    url: SITE_URL,
    locale: 'en_US',
    siteName: SITE_NAME,
  },
  twitter: {
    card: 'summary_large_image',
    site: '@revletme',
    creator: '@revletme',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  // Private inbox routes stay out of search results; public /login opts into indexing.
  robots: {
    index: false,
    follow: true,
  },
  category: 'business',
  ...(googleSiteVerification ? { verification: { google: googleSiteVerification } } : {}),
};

// Shared Knowledge Graph entities matching revlet.me and app.revlet.me so search engines
// connect RevletMail cleanly into the canonical Revlet Organization entity.
const siteSchema = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Organization',
      '@id': `${MARKETING_URL}/#organization`,
      name: ORG_NAME,
      alternateName: ['Revlet Platform', 'RevletMail', 'Revlet Mail', 'Revlet Cloud Control Plane'],
      url: MARKETING_URL,
      logo: {
        '@type': 'ImageObject',
        '@id': `${MARKETING_URL}/#logo`,
        url: `${MARKETING_URL}/favicon-512x512.png`,
        width: 512,
        height: 512,
        caption: ORG_NAME,
      },
      image: { '@id': `${MARKETING_URL}/#logo` },
      description:
        'Revlet helps organizations run their cloud infrastructure with professional business email, simple DNS management, and secure team access in one place.',
      founder: { '@id': `${MARKETING_URL}/about/#shivam-yadav` },
      contactPoint: {
        '@type': 'ContactPoint',
        email: 'hello@revlet.me',
        contactType: 'customer support',
        url: `${CONSOLE_URL}/support`,
        availableLanguage: ['English'],
      },
      sameAs: [
        'https://github.com/codexshivam/revlet',
        'https://github.com/codexshivam/revletmail',
        'https://www.instagram.com/revlet.me',
        'https://www.facebook.com/revletplatform',
        'https://x.com/revletme',
        'https://www.linkedin.com/company/revlet',
      ],
    },
    {
      '@type': 'Person',
      '@id': `${MARKETING_URL}/about/#shivam-yadav`,
      name: 'Shivam Yadav',
      jobTitle: 'Founder & Chief Architect',
      url: `${MARKETING_URL}/about/`,
      worksFor: { '@id': `${MARKETING_URL}/#organization` },
      sameAs: ['https://github.com/codexshivam'],
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: SITE_NAME,
      alternateName: ['Revlet Mail', 'mail.revlet.me'],
      url: SITE_URL,
      description: SITE_DESCRIPTION,
      inLanguage: 'en',
      publisher: { '@id': `${MARKETING_URL}/#organization` },
      isPartOf: { '@id': `${MARKETING_URL}/#website` },
    },
    {
      '@type': ['SoftwareApplication', 'WebApplication'],
      '@id': `${SITE_URL}/#application`,
      name: SITE_NAME,
      alternateName: ['Revlet Mail', 'Revlet Webmail'],
      url: `${SITE_URL}${PAGE_SEO.login.path}`,
      description: SITE_DESCRIPTION,
      applicationCategory: 'CommunicationApplication, BusinessApplication',
      operatingSystem: 'Web browser',
      inLanguage: 'en',
      isAccessibleForFree: true,
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
        availability: 'https://schema.org/InStock',
        url: `${MARKETING_URL}/mail/`,
        description: 'Up to 1,000 custom mailboxes, 25 aliases per mailbox, unlimited incoming email, and 1,000 sends/month at $0/mo.',
      },
      image: `${SITE_URL}/opengraph-image`,
      screenshot: `${SITE_URL}/opengraph-image`,
      publisher: { '@id': `${MARKETING_URL}/#organization` },
      author: { '@id': `${MARKETING_URL}/about/#shivam-yadav` },
      isPartOf: { '@id': `${MARKETING_URL}/#application` },
      featureList: [
        'Custom domain business webmail for organizations and teams',
        'Send from authorized email aliases and team mailing groups',
        'Fast full-text search, conversation threading, and custom labels',
        'Automated inbox filter rules and scheduled snooze',
        'Scheduled email delivery and undo-send safety delay',
        '2-Step Verification with passkeys, hardware keys, and authenticator apps',
      ],
    },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${spaceGrotesk.variable}`}>
      <head>
        <JsonLd data={siteSchema} />
      </head>
      <body className="font-body antialiased bg-[#F8FAFC] text-slate-900">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:px-3.5 focus:py-2 focus:rounded-lg focus:bg-zinc-950 focus:text-white focus:text-xs focus:font-medium focus:shadow-md focus:outline-none"
        >
          Skip to main content
        </a>
        <RevletMailProvider>
          <RevletMailTelemetryProvider />
          <div id="main-content" tabIndex={-1} className="focus:outline-none">
            {children}
          </div>
          <Toaster />
        </RevletMailProvider>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              if ('serviceWorker' in navigator && window.location.protocol === 'https:') {
                window.addEventListener('load', () => {
                  navigator.serviceWorker.register('/sw.js').catch(() => {});
                });
              }
            `,
          }}
        />
      </body>
    </html>
  );
}
