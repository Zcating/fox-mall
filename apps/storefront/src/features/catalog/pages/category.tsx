import { useSuspenseQuery } from '@tanstack/react-query';
import { Suspense } from 'react';

import { Breadcrumbs } from '@/components/atoms/Breadcrumbs/Breadcrumbs';
import { NotFoundView } from '@/components/molecules/NotFoundView/NotFoundView';
import { ProductListingSkeleton } from '@/components/organisms/ProductListingSkeleton/ProductListingSkeleton';
import { SearchProductsListing } from '@/components/sections/ProductListing/SearchProductsListing';
import { categoryQueryOptions, collectCategorySubtreeIds } from '@/lib/data/categories';
import { searchProductsQueryOptions } from '@/lib/data/products';
import { getBaseUrl } from '@/lib/helpers/base-url';
import { useParams } from '@/lib/navigation';

export function CategoryPage() {
  const { category: categoryHandle, locale } = useParams();

  return (
    <main className="container">
      <Suspense
        fallback={
          <div aria-busy="true" data-testid="category-page-loading">
            <ProductListingSkeleton />
          </div>
        }
      >
        <CategoryContent categoryHandle={categoryHandle} locale={locale} />
      </Suspense>
    </main>
  );
}

function CategoryContent({ categoryHandle, locale }: { categoryHandle: string; locale: string }) {
  const { data: category } = useSuspenseQuery(categoryQueryOptions(categoryHandle));

  if (!category) {
    return <NotFoundView />;
  }

  const categoryIds = collectCategorySubtreeIds(category);

  return <CategoryBody category={category} categoryIds={categoryIds} locale={locale} />;
}

function CategoryBody({
  category,
  categoryIds,
  locale,
}: {
  category: { id: string; name: string; handle: string };
  categoryIds: string[];
  locale: string;
}) {
  const baseUrl = getBaseUrl();
  const { data } = useSuspenseQuery(
    searchProductsQueryOptions({ countryCode: locale, category_id: categoryIds }),
  );

  const itemList = data.products.slice(0, 8).map((product, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    url: `${baseUrl}/${locale}/products/${product.handle}`,
    name: product.title,
  }));

  const breadcrumbsItems = [
    {
      path: category.handle,
      label: category.name,
    },
  ];

  return (
    <>
      <script
        id="ld-breadcrumbs-category"
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
              {
                '@type': 'ListItem',
                position: 1,
                name: category.name,
                item: `${baseUrl}/${locale}/categories/${category.handle}`,
              },
            ],
          }),
        }}
      />
      <script
        id="ld-itemlist-category"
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

      <h1 className="heading-xl uppercase">{category.name}</h1>

      <SearchProductsListing category_id={categoryIds} locale={locale} />
    </>
  );
}
