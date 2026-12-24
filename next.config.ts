import path from 'path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: path.join(__dirname),
  serverExternalPackages: ['pdfjs-dist'],
  // PDF.js loads its worker and native bindings dynamically, outside Next's static import graph.
  outputFileTracingIncludes: {
    '/api/mcp': [
      './node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
      './node_modules/@napi-rs/canvas*/**/*',
    ],
  },
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  compiler: {
    removeConsole: process.env.NODE_ENV === 'production' ? { exclude: ['error'] } : false,
  },
  async headers() {
    const noindexAssetHeaders = [{ key: 'X-Robots-Tag', value: 'noindex' }];
    return [
      {
        source: '/_next/static/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
          ...noindexAssetHeaders,
        ],
      },
      {
        source: '/(favicon.ico|favicon.svg|favicon-:size.png|apple-touch-icon.png|manifest.json|opengraph-image|twitter-image)',
        headers: noindexAssetHeaders,
      },
      {
        source: '/:path*/(opengraph-image|twitter-image)',
        headers: noindexAssetHeaders,
      },
      {
        source: '/((?!api/mail/attachments/?$).*)',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), interest-cohort=(), payment=()',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
