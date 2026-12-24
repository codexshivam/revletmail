import { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/seo';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: [
          'Googlebot',
          'Googlebot-Image',
          'Google-Extended',
          'Bingbot',
          'Applebot',
          'Applebot-Extended',
          'GPTBot',
          'OAI-SearchBot',
          'ChatGPT-User',
          'ClaudeBot',
          'Claude-SearchBot',
          'Claude-User',
          'PerplexityBot',
          'Perplexity-User',
          'DuckAssistBot',
          'Google-CloudVertexBot',
          'Amazonbot',
          'Meta-ExternalAgent',
          'MistralAI-User',
          'YouBot',
          'CCBot',
          'Bytespider',
        ],
        allow: '/',
        disallow: ['/mail', '/api', '/admin', '/cdn-cgi/'],
      },
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/mail', '/api', '/admin', '/cdn-cgi/'],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
