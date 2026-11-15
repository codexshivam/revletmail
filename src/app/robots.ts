import { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/seo';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      // Search engines and AI crawlers may index public login and brand metadata only.
      // Authenticated mailbox routes and internal APIs are disallowed.
      {
        userAgent: '*',
        allow: ['/login', '/opengraph-image', '/twitter-image', '/login/opengraph-image', '/llms.txt', '/llms-full.txt'],
        disallow: ['/mail/', '/api/'],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
