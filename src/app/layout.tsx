import type { Metadata } from 'next';
import { Inter, Space_Grotesk } from 'next/font/google';
import './globals.css';
import { RevletMailProvider } from '@/context/revlet-mail-context';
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
    default: 'Revlet Mail | Multi-Tenant Custom Domain Email, JMAP Webmail & Alias Directory',
    template: '%s | Revlet Mail',
  },
  description:
    'Multi-tenant custom domain email platform powered by Stalwart Mail Server (JMAP + RocksDB + Cloudflare R2) and AWS SES v2 Outbound Relay with full multi-level email aliasing.',
  applicationName: 'Revlet Mail',
  authors: [{ name: 'Shivam Yadav', url: 'https://github.com/codexshivam' }],
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/favicon.svg', type: 'image/svg+xml' },
    ],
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
        <RevletMailProvider>
          {children}
          <Toaster />
        </RevletMailProvider>
      </body>
    </html>
  );
}
