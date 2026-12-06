import { Metadata } from 'next';
import { JsonLd } from '@/components/seo/json-ld';
import { buildPageMetadata, PAGE_SEO, SITE_URL, MARKETING_URL } from '@/lib/seo';

const page = PAGE_SEO.login;

export const metadata: Metadata = buildPageMetadata({ ...page, indexable: true });

const loginPageLd = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebPage',
      '@id': `${SITE_URL}${page.path}#webpage`,
      url: `${SITE_URL}${page.path}`,
      name: page.ogTitle,
      description: page.description,
      inLanguage: 'en-US',
      isPartOf: { '@id': `${SITE_URL}/#website` },
      about: { '@id': `${SITE_URL}/#application` },
      mainEntity: { '@id': `${SITE_URL}/#application` },
      primaryImageOfPage: {
        '@type': 'ImageObject',
        url: `${SITE_URL}${page.path}/opengraph-image`,
        width: 1200,
        height: 630,
      },
      potentialAction: {
        '@type': 'UseAction',
        target: `${SITE_URL}${page.path}`,
      },
      speakable: {
        '@type': 'SpeakableSpecification',
        cssSelector: ['h1'],
      },
      breadcrumb: { '@id': `${SITE_URL}${page.path}#breadcrumb` },
    },
    {
      '@type': 'BreadcrumbList',
      '@id': `${SITE_URL}${page.path}#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Revlet Platform', item: `${MARKETING_URL}/` },
        { '@type': 'ListItem', position: 2, name: 'RevletMail', item: `${SITE_URL}${page.path}` },
      ],
    },
  ],
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <JsonLd data={loginPageLd} />
      {children}
    </>
  );
}
