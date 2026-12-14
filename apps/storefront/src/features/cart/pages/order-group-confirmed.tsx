import { useSuspenseQuery } from '@tanstack/react-query';
import { Suspense } from 'react';

import { NotFoundView } from '@/components/molecules/NotFoundView/NotFoundView';
import { RouteFallback } from '@/components/molecules/RouteFallback/RouteFallback';
import { OrderDetailsSection } from '@/components/sections/OrderDetailsSection/OrderDetailsSection';
import { orderGroupQueryOptions } from '@/lib/data/orders';
import { useParams } from '@/lib/navigation';

export function OrderGroupConfirmedPage() {
  const { id } = useParams();

  return (
    <Suspense fallback={<RouteFallback />}>
      <OrderGroupConfirmedContent id={id} />
    </Suspense>
  );
}

function OrderGroupConfirmedContent({ id }: { id: string }) {
  const { data: orderGroup } = useSuspenseQuery(orderGroupQueryOptions(id));

  if (!orderGroup) {
    return <NotFoundView />;
  }

  const email = (orderGroup.orders ?? []).find((order) => order.email)?.email;

  return (
    <main className="container" data-testid="order-group-confirmed-page">
      <div className="text-center py-10">
        <h1 className="heading-md uppercase mb-4">
          Thank you! Your order was placed successfully.
        </h1>
        {email && (
          <p className="label-md text-secondary">
            We have sent the order confirmation details to{' '}
            <span className="text-primary" data-testid="order-email">
              {email}
            </span>
            .
          </p>
        )}
      </div>
      <h2 className="heading-sm uppercase mb-6">Order set #{orderGroup.display_id}</h2>
      <OrderDetailsSection orderGroup={orderGroup} />
    </main>
  );
}
