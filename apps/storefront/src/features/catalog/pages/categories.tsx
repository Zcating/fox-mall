import { useSuspenseQuery } from '@tanstack/react-query';

import { Breadcrumbs } from '@/components/atoms/Breadcrumbs/Breadcrumbs';
import { SearchProductsListing } from '@/components/sections/ProductListing/SearchProductsListing';
import { searchProductsQueryOptions } from '@/lib/data/products';
import { getBaseUrl } from '@/lib/helpers/base-url';
import { useParams } from '@/lib/navigation';

export function CategoriesPage() {
  const { locale } = useParams();
  const baseUrl = getBaseUrl();
  const { data } = useSuspenseQuery(
    searchProductsQueryOptions({ countryCode: locale }),
  );

  const itemList = data.products.slice(0, 8).map((product, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    url: `${baseUrl}/${locale}/products/${product.handle}`,
    name: product.title,
  }));

  const breadcrumbsItems = [
    {
      path: '/',
      label: 'All Products',
    },
  ];

  return (
    <main className="container">
      <script
        id="ld-breadcrumbs-categories"
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
              {
                '@type': 'ListItem',
                position: 1,
                name: 'All Products',
                item: `${baseUrl}/${locale}/categories`,
              },
            ],
          }),
        }}
      />
      <script
        id="ld-itemlist-categories"
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'ItemList',
            itemListElement: itemList,
          }),
        }}
      />
      <div className="hidden md:block mb-2">
        <Breadcrumbs items={breadcrumbsItems} />
      </div>

      <h1 className="heading-xl uppercase">All Products</h1>

      <SearchProductsListing locale={locale} />
    </main>
  );
}
