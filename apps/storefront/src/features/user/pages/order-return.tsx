import { useSuspenseQuery } from '@tanstack/react-query';
import { Suspense } from 'react';

import { RouteFallback } from '@/components/molecules/RouteFallback/RouteFallback';
import { OrderReturnSection } from '@/components/sections/OrderReturnSection/OrderReturnSection';
import {
  orderQueryOptions,
  returnMethodsQueryOptions,
  returnReasonsQueryOptions,
} from '@/lib/data/orders';
import { useParams } from '@/lib/navigation';
import type { StoreCardShippingMethod } from '@/components/sections/CartShippingMethodsSection/CartShippingMethodsSection';

export function OrderReturnPage() {
  const { id } = useParams();

  return (
    <Suspense fallback={<RouteFallback />}>
      <OrderReturnContent id={id} />
    </Suspense>
  );
}

function OrderReturnContent({ id }: { id: string }) {
  const { data: order } = useSuspenseQuery(orderQueryOptions(id));
  const { data: returnReasons } = useSuspenseQuery(returnReasonsQueryOptions());
  const { data: returnMethods } = useSuspenseQuery(returnMethodsQueryOptions(id));

  return (
    <main className="container">
      <OrderReturnSection
        order={order}
        returnReasons={returnReasons}
        shippingMethods={returnMethods as StoreCardShippingMethod[]}
      />
    </main>
  );
}
