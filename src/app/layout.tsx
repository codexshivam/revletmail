import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { Inter } from 'next/font/google';
import './globals.css';
import { ThemeProvider } from '@/components/theme/theme-provider';
import { themeBootstrapScript } from '@/components/theme/theme-preference';
import { RevletMailTelemetryProvider } from '@/lib/firebase-telemetry';
import { RuntimeScriptGuard } from '@/components/security/runtime-script-guard';
import { RouteVitalsMonitor } from '@/components/webmail/route-vitals-monitor';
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

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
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
      { url: '/favicon.ico', sizes: '48x48' },
      { url: '/favicon-48x48.png', type: 'image/png', sizes: '48x48' },
      { url: '/favicon-96x96.png', type: 'image/png', sizes: '96x96' },
      { url: '/favicon-144x144.png', type: 'image/png', sizes: '144x144' },
      { url: '/favicon-192x192.png', type: 'image/png', sizes: '192x192' },
      { url: '/favicon.svg', type: 'image/svg+xml', sizes: 'any' },
    ],
    shortcut: '/favicon.ico',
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
      legalName: ORG_NAME,
      alternateName: ['Revlet', 'Revlet Cloud', 'RevletMail', 'Revlet Mail', 'Revlet Console'],
      url: `${MARKETING_URL}/`,
      logo: {
        '@type': 'ImageObject',
        '@id': `${MARKETING_URL}/#logo`,
        url: `${MARKETING_URL}/favicon-512x512.png`,
        contentUrl: `${MARKETING_URL}/favicon-512x512.png`,
        width: 512,
        height: 512,
        caption: ORG_NAME,
      },
      image: { '@id': `${MARKETING_URL}/#logo` },
      description:
        'Revlet Platform is an enterprise cloud infrastructure platform unifying custom-domain business email (RevletMail), 1-second global DNS management, shared team mailboxes, and organization access controls in one console.',
      foundingDate: '2024',
      founder: { '@id': `${MARKETING_URL}/about/#shivam-yadav` },
      email: 'hello@revlet.me',
      publishingPrinciples: `${MARKETING_URL}/privacy/`,
      contactPoint: [
        {
          '@type': 'ContactPoint',
          email: 'hello@revlet.me',
          contactType: 'customer support',
          url: `${MARKETING_URL}/contact/`,
          availableLanguage: ['English'],
        },
        {
          '@type': 'ContactPoint',
          email: 'hello@revlet.me',
          contactType: 'technical support',
          url: `${CONSOLE_URL}/support`,
          availableLanguage: ['English'],
        },
      ],
      sameAs: [
        'https://www.instagram.com/revlet.me',
        'https://www.facebook.com/revletplatform',
        'https://x.com/revletme',
        'https://www.linkedin.com/company/revlet',
        'https://github.com/codexshivam/revlet',
      ],
      brand: [
        {
          '@type': 'Brand',
          name: 'Revlet Platform',
          alternateName: 'Revlet',
          url: `${MARKETING_URL}/`,
          logo: `${MARKETING_URL}/favicon-512x512.png`,
        },
        {
          '@type': 'Brand',
          name: 'Revlet Console',
          url: `${CONSOLE_URL}/login`,
          logo: `${CONSOLE_URL}/favicon-512x512.png`,
        },
        {
          '@type': 'Brand',
          name: 'RevletMail',
          alternateName: 'Revlet Mail',
          url: `${SITE_URL}${PAGE_SEO.login.path}`,
          logo: `${SITE_URL}/favicon-512x512.png`,
        },
      ],
      owns: [
        { '@id': `${MARKETING_URL}/#application` },
        { '@id': `${CONSOLE_URL}/#application` },
        { '@id': `${SITE_URL}/#application` },
      ],
    },
    {
      '@type': 'Person',
      '@id': `${MARKETING_URL}/about/#shivam-yadav`,
      name: 'Shivam Yadav',
      jobTitle: 'Founder & Chief Architect',
      url: `${MARKETING_URL}/about/`,
      worksFor: { '@id': `${MARKETING_URL}/#organization` },
      sameAs: [
        'https://shivm.co/',
        'https://shivamyadav.com.np/',
        'https://www.linkedin.com/in/shivmco/',
        'https://x.com/shivmco',
        'https://github.com/codexshivam',
        'https://www.instagram.com/shvmco/',
        'https://www.facebook.com/shvmco',
      ],
    },
    {
      '@type': 'WebSite',
      '@id': `${SITE_URL}/#website`,
      name: SITE_NAME,
      alternateName: ['Revlet Mail', 'Revlet Platform', 'mail.revlet.me'],
      url: `${SITE_URL}${PAGE_SEO.login.path}`,
      description: SITE_DESCRIPTION,
      inLanguage: 'en-US',
      publisher: { '@id': `${MARKETING_URL}/#organization` },
    },
    {
      '@type': ['SoftwareApplication', 'WebApplication'],
      '@id': `${SITE_URL}/#application`,
      name: SITE_NAME,
      alternateName: ['Revlet Mail', 'Revlet Webmail'],
      url: `${SITE_URL}${PAGE_SEO.login.path}`,
      description: SITE_DESCRIPTION,
      applicationCategory: ['CommunicationApplication', 'BusinessApplication'],
      operatingSystem: 'Web browser',
      inLanguage: 'en',
      isAccessibleForFree: true,
      offers: [
        {
          '@type': 'Offer',
          name: 'Free Plan',
          price: '0',
          priceCurrency: 'USD',
          availability: 'https://schema.org/InStock',
          url: `${MARKETING_URL}/pricing/`,
          description:
            'Unlimited users, 25 aliases per user, unlimited incoming email, unlimited groups and shared inboxes, IMAP/POP, and 1,000 sends/month at $0/mo.',
        },
        {
          '@type': 'Offer',
          name: 'Paid Plan',
          price: '29',
          priceCurrency: 'USD',
          availability: 'https://schema.org/InStock',
          url: `${MARKETING_URL}/pricing/`,
          description:
            '25,000 monthly sends ($0.20/1k overage), unlimited aliases, legal & compliance tools, and priority support ($29/mo or ₹2,700/mo).',
        },
      ],
      image: `${SITE_URL}/login/opengraph-image`,
      screenshot: `${SITE_URL}/login/opengraph-image`,
      softwareVersion: '1.0.0',
      sameAs: 'https://github.com/codexshivam/revletmail',
      publisher: { '@id': `${MARKETING_URL}/#organization` },
      author: { '@id': `${MARKETING_URL}/about/#shivam-yadav` },
      isPartOf: { '@id': `${MARKETING_URL}/#application` },
      featureList: [
        'Custom domain business webmail for organizations and teams',
        'Delegated shared team mailboxes, aliases, and distribution groups',
        'Fast full-text search, conversation threading, and custom labels',
        'Automated inbox filter rules, scheduled send, snooze, and undo-send safety delay',
        'IMAP/POP3 external client access with device-specific app passwords',
        'Automatic 14-day Spam & Trash retention (plus Legal Hold & SIEM logs on Paid)',
        '2-Step Verification with passkeys, hardware keys, and authenticator apps',
      ],
    },
    {
      '@type': 'SiteNavigationElement',
      '@id': `${SITE_URL}/#nav-login`,
      name: 'Sign In to RevletMail',
      description: 'Sign in to RevletMail for fast, ad-free custom domain business email with passkey security.',
      url: `${SITE_URL}${PAGE_SEO.login.path}`,
      isPartOf: { '@id': `${SITE_URL}/#website` },
    },
    {
      '@type': 'SiteNavigationElement',
      '@id': `${SITE_URL}/#nav-setup`,
      name: 'RevletMail Setup Guide',
      description: 'Activate free custom domain business email on RevletMail in 5 simple steps.',
      url: `${MARKETING_URL}/mail/setup/`,
      isPartOf: { '@id': `${SITE_URL}/#website` },
    },
    {
      '@type': 'SiteNavigationElement',
      '@id': `${SITE_URL}/#nav-support`,
      name: 'Help & Support',
      description: 'Best-in-class support and a guided approach to RevletMail and Revlet Platform.',
      url: `${MARKETING_URL}/contact/`,
      isPartOf: { '@id': `${SITE_URL}/#website` },
    },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const headersList = await headers();
  const cspNonce = headersList.get('x-csp-nonce') || undefined;

  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script nonce={cspNonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: themeBootstrapScript }} />
        <JsonLd data={siteSchema} nonce={cspNonce} />
      </head>
      <body className="font-body antialiased bg-background text-foreground">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:px-4 focus:py-2 focus:rounded-control focus:bg-primary focus:text-primary-foreground focus:text-xs focus:font-medium focus:shadow-md focus:outline-none"
        >
          Skip to main content
        </a>
        <ThemeProvider>
          <RuntimeScriptGuard />
          <RevletMailTelemetryProvider />
          <RouteVitalsMonitor />
          <div id="main-content" tabIndex={-1} className="focus:outline-none">
            {children}
          </div>
          <Toaster />
        </ThemeProvider>
        <script nonce={cspNonce} src="/sw-register.js" defer />
      </body>
    </html>
  );
}
