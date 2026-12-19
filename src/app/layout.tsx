import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { Inter } from 'next/font/google';
import './globals.css';
import { ThemeProvider } from '@/components/theme/theme-provider';
import { themeBootstrapScript } from '@/components/theme/theme-preference';
import { RevletMailTelemetryProvider } from '@/lib/firebase-telemetry';
import { RuntimeScriptGuard } from '@/components/security/runtime-script-guard';
import { RouteVitalsMonitor } from '@/components/webmail/route-vitals-monitor';
import { MobileAppInstallPopup } from '@/components/webmail/mobile-app-install-popup';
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
  ],
  creator: ORG_NAME,
  publisher: ORG_NAME,
  manifest: '/manifest.json',
  formatDetection: { telephone: false, email: false, address: false },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: '48x48 32x32 16x16' },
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
      name: 'Revlet',
      legalName: ORG_NAME,
      alternateName: ['Revlet Platform', 'RevletMail', 'Revlet Mail', 'Revlet Admin Center'],
      url: `${MARKETING_URL}/`,
      logo: {
        '@type': 'ImageObject',
        '@id': `${MARKETING_URL}/#logo`,
        url: `${MARKETING_URL}/brand/revlet-logo-512.png`,
        contentUrl: `${MARKETING_URL}/brand/revlet-logo-512.png`,
        width: 512,
        height: 512,
        encodingFormat: 'image/png',
        caption: 'Revlet Logo',
      },
      image: { '@id': `${MARKETING_URL}/#logo` },
      description:
        'Revlet Platform builds flat-rate business email infrastructure powered by Amazon Web Services, including RevletMail (mail.revlet.me), Revlet Admin Center (app.revlet.me), Revlet Migrator, and Draft-Only Mail MCP.',
      foundingDate: '2026-12',
      founder: { '@id': `${MARKETING_URL}/company/#shivam-yadav` },
      email: 'hello@revlet.me',
      publishingPrinciples: `${MARKETING_URL}/privacy/`,
      contactPoint: [
        {
          '@type': 'ContactPoint',
          email: 'hello@revlet.me',
          contactType: 'customer support',
          url: `${MARKETING_URL}/support/`,
          availableLanguage: ['English'],
        },
        {
          '@type': 'ContactPoint',
          email: 'hello@revlet.me',
          contactType: 'technical support',
          url: `${MARKETING_URL}/support/`,
          availableLanguage: ['English'],
        },
      ],
      sameAs: [
        'https://www.facebook.com/revletplatform',
        'https://www.instagram.com/revlet.me',
        'https://x.com/revletme',
        'https://www.linkedin.com/company/revletme',
      ],
      brand: [
        {
          '@type': 'Brand',
          name: 'Revlet',
          alternateName: 'Revlet Platform',
          url: `${MARKETING_URL}/`,
          logo: `${MARKETING_URL}/brand/revlet-logo-512.png`,
        },
        {
          '@type': 'Brand',
          name: 'RevletMail',
          alternateName: 'Revlet Mail',
          url: `${SITE_URL}${PAGE_SEO.login.path}`,
          logo: `${SITE_URL}/favicon-512x512.png`,
        },
        {
          '@type': 'Brand',
          name: 'Revlet Admin Center',
          alternateName: 'Admin Center',
          url: `${CONSOLE_URL}/login`,
          logo: `${CONSOLE_URL}/favicon-512x512.png`,
        },
      ],
      owns: [
        { '@id': `${MARKETING_URL}/#software` },
        { '@id': `${CONSOLE_URL}/#application` },
        { '@id': `${SITE_URL}/#application` },
      ],
    },
    {
      '@type': 'Person',
      '@id': `${MARKETING_URL}/company/#shivam-yadav`,
      name: 'Shivam Yadav',
      jobTitle: 'Founder & Chief Architect',
      url: `${MARKETING_URL}/company/`,
      worksFor: { '@id': `${MARKETING_URL}/#organization` },
      sameAs: [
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
      alternateName: ['Revlet Mail', 'Revlet Webmail', 'mail.revlet.me'],
      url: `${SITE_URL}/`,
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
      isAccessibleForFree: false,
      offers: [
        {
          '@type': 'Offer',
          name: 'Standard Plan',
          price: '4.99',
          priceCurrency: 'USD',
          availability: 'https://schema.org/InStock',
          url: `${MARKETING_URL}/pricing/`,
          description:
            'Unlimited users, 25 aliases per user, unlimited incoming email, unlimited Group Mails and Shared Inboxes, Implicit-TLS IMAP/POP3/SMTP, Draft-Only Mail MCP, and 1,000 monthly outbound sends (hard stop, zero overages). $4.99/mo USD worldwide including Nepal; ₹400/mo INR in India only.',
        },
        {
          '@type': 'Offer',
          name: 'Pro Plan',
          price: '44.99',
          priceCurrency: 'USD',
          availability: 'https://schema.org/InStock',
          url: `${MARKETING_URL}/pricing/`,
          description:
            'Unlimited users and aliases, 25,000 monthly outbound sends (hard stop, zero overages), Legal Holds, eDiscovery, DLP, 90-day Quarantine, 365-day SIEM audit logs, and Priority Support. $44.99/mo USD worldwide including Nepal; ₹3,500/mo INR in India only.',
        },
      ],
      image: `${SITE_URL}/login/opengraph-image`,
      screenshot: `${SITE_URL}/login/opengraph-image`,
      publisher: { '@id': `${MARKETING_URL}/#organization` },
      author: { '@id': `${MARKETING_URL}/company/#shivam-yadav` },
      isPartOf: { '@id': `${MARKETING_URL}/#software` },
      featureList: [
        'Custom-domain business webmail powered by Amazon Web Services',
        'Shared Inboxes with thread ownership, internal notes, live collision guard, and zero shared passwords',
        'Moderated Group Mails, 1-to-1 aliases, and instant offboarding',
        'Draft-Only Mail MCP server for Claude, Cursor, and AI workflows (Allow All requires send/write scope)',
        'Implicit-TLS IMAP (993), POP3 (995), and SMTP (465) on mx.revlet.me with revocable MFA device keys',
        'Legal Holds, eDiscovery exports, outbound DLP, 90-day Quarantine, and 365-day SIEM logs on Pro',
        'Hardware WebAuthn passkeys and TOTP 2-Step Verification',
      ],
    },
    {
      '@type': 'SiteNavigationElement',
      '@id': `${SITE_URL}/#nav-login`,
      name: 'Sign In to RevletMail',
      description: 'Sign in to RevletMail for fast, ad-free custom-domain business email with passkey security.',
      url: `${SITE_URL}${PAGE_SEO.login.path}`,
      isPartOf: { '@id': `${SITE_URL}/#website` },
    },
    {
      '@type': 'SiteNavigationElement',
      '@id': `${SITE_URL}/#nav-setup`,
      name: 'Domain Setup Guide',
      description: 'Connect your custom domain and publish MX, SPF, 2048-bit DKIM, and DMARC records.',
      url: `${MARKETING_URL}/docs/domain-setup/`,
      isPartOf: { '@id': `${SITE_URL}/#website` },
    },
    {
      '@type': 'SiteNavigationElement',
      '@id': `${SITE_URL}/#nav-support`,
      name: 'Help & Support',
      description: 'Get assisted email setup, migration help, or technical support via hello@revlet.me.',
      url: `${MARKETING_URL}/support/`,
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
          <MobileAppInstallPopup />
          <Toaster />
        </ThemeProvider>
        <script nonce={cspNonce} src="/sw-register.js" defer />
      </body>
    </html>
  );
}
