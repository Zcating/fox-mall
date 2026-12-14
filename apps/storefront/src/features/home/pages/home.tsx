import { BannerSection } from '@/components/sections/BannerSection/BannerSection';
import { BlogSection } from '@/components/sections/BlogSection/BlogSection';
import { Hero } from '@/components/sections/Hero/Hero';
import { HomeCategories } from '@/components/sections/HomeCategories/HomeCategories';
import { HomeProductSection } from '@/components/sections/HomeProductSection/HomeProductSection';
import { ShopByStyleSection } from '@/components/sections/ShopByStyle/ShopByStyleSection';
import { getBaseUrl } from '@/lib/helpers/base-url';
import { toHreflang } from '@/lib/helpers/hreflang';
import { useParams } from '@/lib/navigation';

export function HomePage() {
  const { locale } = useParams();
  const baseUrl = getBaseUrl();
  const siteName = process.env.NEXT_PUBLIC_SITE_NAME || 'fox-mall B2C Demo - Marketplace Storefront';

  return (
    <main className="flex flex-col gap-8 row-start-2 items-center sm:items-start text-primary">
      <link
        rel="preload"
        as="image"
        href="/images/hero/Image.jpg"
        imageSrcSet="/images/hero/Image.jpg 700w"
        imageSizes="(min-width: 1024px) 50vw, 100vw"
      />
      <script
        id="ld-org"
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'Organization',
            name: siteName,
            url: `${baseUrl}/${locale}`,
            logo: `${baseUrl}/favicon.ico`,
          }),
        }}
      />
      <script
        id="ld-website"
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'WebSite',
            name: siteName,
            url: `${baseUrl}/${locale}`,
            inLanguage: toHreflang(locale),
          }),
        }}
      />

      <Hero
        image="/images/hero/Image.jpg"
        heading="Snag your style in a flash"
        paragraph="Buy, sell, and discover pre-loved gems from the trendiest brands."
        buttons={[
          { label: 'Buy now', path: '/categories' },
          {
            label: 'Sell now',
            path: process.env.NEXT_PUBLIC_VENDOR_URL || 'https://vendor.mercurjs.com',
          },
        ]}
      />
      <div className="px-4 lg:px-8 w-full">
        <HomeProductSection heading="trending listings" locale={locale} home />
      </div>
      <div className="px-4 lg:px-8 w-full">
        <HomeCategories heading="SHOP BY CATEGORY" />
      </div>
      <BannerSection />
      <ShopByStyleSection />
      <BlogSection />
    </main>
  );
}
