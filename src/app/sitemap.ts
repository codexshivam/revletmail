import { MetadataRoute } from 'next';
import { SITE_URL, PAGE_SEO } from '@/lib/seo';

// Only public, indexable routes belong in sitemap.xml.
// Authenticated inbox routes are intentionally excluded.
export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date('2026-12-07T00:00:00.000Z');

  return [
    {
      url: `${SITE_URL}${PAGE_SEO.login.path}`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 1.0,
      images: [`${SITE_URL}${PAGE_SEO.login.path}/opengraph-image`],
    },
  ];
}
