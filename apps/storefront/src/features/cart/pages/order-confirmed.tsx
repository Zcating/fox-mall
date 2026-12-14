import { useSuspenseQuery } from '@tanstack/react-query';
import { Suspense } from 'react';

import { NotFoundView } from '@/components/molecules/NotFoundView/NotFoundView';
import { RouteFallback } from '@/components/molecules/RouteFallback/RouteFallback';
import { OrderConfirmedSection } from '@/components/sections/OrderConfirmedSection/OrderConfirmedSection';
import { orderQueryOptions } from '@/lib/data/orders';
import { useParams } from '@/lib/navigation';

export function OrderConfirmedPage() {
  const { id } = useParams();

  return (
    <Suspense fallback={<RouteFallback />}>
      <OrderConfirmedContent id={id} />
    </Suspense>
  );
}

function OrderConfirmedContent({ id }: { id: string }) {
  const { data: order } = useSuspenseQuery(orderQueryOptions(id));

  if (!order) {
    return <NotFoundView />;
  }

  return (
    <main className="container">
      <OrderConfirmedSection order={order} />
    </main>
  );
}
