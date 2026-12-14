import { Suspense } from 'react';

import {
  ProductDetailsPage,
  ProductDetailsPageSkeleton,
} from '@/components/sections/ProductDetailsPage/ProductDetailsPage';
import { useParams } from '@/lib/navigation';

export function ProductPage() {
  const { handle, locale } = useParams();

  return (
    <main className="container">
      <Suspense fallback={<ProductDetailsPageSkeleton />}>
        <ProductDetailsPage handle={handle} locale={locale} />
      </Suspense>
    </main>
  );
}
