import { useSuspenseQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { Suspense } from 'react';

import { BackToOrdersLink } from '@/components/molecules/BackToOrdersLink/BackToOrdersLink';
import { RouteFallback } from '@/components/molecules/RouteFallback/RouteFallback';
import { UserNavigation } from '@/components/molecules/UserNavigation/UserNavigation';
import { OrderDetailsSection } from '@/components/sections/OrderDetailsSection/OrderDetailsSection';
import { orderGroupQueryOptions } from '@/lib/data/orders';
import { useParams } from '@/lib/navigation';

export function OrderDetailPage() {
  const { id } = useParams();

  return (
    <Suspense fallback={<RouteFallback />}>
      <OrderDetailContent id={id} />
    </Suspense>
  );
}

function OrderDetailContent({ id }: { id: string }) {
  const { data: orderGroup } = useSuspenseQuery(orderGroupQueryOptions(id));

  return (
    <main className="container">
      <div className="grid grid-cols-1 md:grid-cols-4 mt-6 gap-5 md:gap-8">
        <UserNavigation />
        <div className="md:col-span-3">
          <BackToOrdersLink />
          <div className="sm:flex items-center justify-between">
            <h1 className="heading-md uppercase my-8">Order set #{orderGroup?.display_id}</h1>
            <p className="label-md text-secondary">
              Order date:{' '}
              <span className="text-primary">
                {format(orderGroup?.created_at || '', 'yyyy-MM-dd')}
              </span>
            </p>
          </div>
          <OrderDetailsSection orderGroup={orderGroup} />
        </div>
      </div>
    </main>
  );
}
