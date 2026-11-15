import type { Metadata } from 'next';
import { Inter, Space_Grotesk } from 'next/font/google';
import './globals.css';
import { RevletMailProvider } from '@/context/revlet-mail-context';
import { RevletMailTelemetryProvider } from '@/lib/firebase-telemetry';
import { Toaster } from '@/components/ui/toaster';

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

export const metadata: Metadata = {
  title: {
    default: 'Inbox | Revlet Mail',
    template: '%s | Revlet Mail',
  },
  description:
    'Multi-tenant custom domain email platform powered by Stalwart Mail Server (JMAP + RocksDB + Cloudflare R2) and AWS SES v2 Outbound Relay with full multi-level email aliasing.',
  applicationName: 'Revlet Mail',
  manifest: '/manifest.json',
  authors: [{ name: 'Shivam Yadav', url: 'https://github.com/codexshivam' }],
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
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${spaceGrotesk.variable}`}>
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
