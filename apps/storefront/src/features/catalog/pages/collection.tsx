import { useSuspenseQuery } from '@tanstack/react-query';
import { Suspense } from 'react';

import { Breadcrumbs } from '@/components/atoms/Breadcrumbs/Breadcrumbs';
import { NotFoundView } from '@/components/molecules/NotFoundView/NotFoundView';
import { ProductListingSkeleton } from '@/components/organisms/ProductListingSkeleton/ProductListingSkeleton';
import { SearchProductsListing } from '@/components/sections/ProductListing/SearchProductsListing';
import { collectionQueryOptions } from '@/lib/data/collections';
import { useParams } from '@/lib/navigation';

export function CollectionPage() {
  const { handle, locale } = useParams();

  return (
    <main className="container">
      <Suspense
        fallback={
          <div aria-busy="true" data-testid="collection-page-loading">
            <ProductListingSkeleton />
          </div>
        }
      >
        <CollectionContent handle={handle} locale={locale} />
      </Suspense>
    </main>
  );
}

function CollectionContent({ handle, locale }: { handle: string; locale: string }) {
  const { data: collection } = useSuspenseQuery(collectionQueryOptions(handle));

  if (!collection) {
    return <NotFoundView />;
  }

  const breadcrumbsItems = [
    {
      path: collection.handle,
      label: collection.title,
    },
  ];

  return (
    <>
      <div className="hidden md:block mb-2">
        <Breadcrumbs items={breadcrumbsItems} />
      </div>

      <h1 className="heading-xl uppercase">{collection.title}</h1>

      <SearchProductsListing collection_id={collection.id} locale={locale} />
    </>
  );
}
