import { useSuspenseQuery } from '@tanstack/react-query';
import { Suspense } from 'react';

import { NotFoundView } from '@/components/molecules/NotFoundView/NotFoundView';
import { RouteFallback } from '@/components/molecules/RouteFallback/RouteFallback';
import { SellerTabs } from '@/components/organisms/SellerTabs/SellerTabs';
import { SellerPageHeader } from '@/components/sections/SellerPageHeader/SellerPageHeader';
import { customerQueryOptions } from '@/lib/data/customer';
import { sellerQueryOptions } from '@/lib/data/seller';
import { useParams, useSearchParams } from '@/lib/navigation';

export function SellerPage() {
  const { handle, locale } = useParams();

  return (
    <main className="container">
      <Suspense fallback={<RouteFallback />}>
        <SellerContent handle={handle} locale={locale} />
      </Suspense>
    </main>
  );
}

function SellerContent({ handle, locale }: { handle: string; locale: string }) {
  const { data: seller } = useSuspenseQuery(sellerQueryOptions(handle));
  const { data: user } = useSuspenseQuery(customerQueryOptions());
  const searchParams = useSearchParams();

  if (!seller) {
    return <NotFoundView />;
  }

  const pageNumber = Number(searchParams.get('page')) || 1;

  return (
    <>
      <SellerPageHeader header seller={seller} user={user ?? null} />
      <SellerTabs
        tab="offers"
        seller_id={seller.id}
        seller_handle={seller.handle}
        locale={locale}
        page={pageNumber}
      />
    </>
  );
}
