import { useSuspenseQuery } from '@tanstack/react-query';
import { Suspense } from 'react';

import { RouteFallback } from '@/components/molecules/RouteFallback/RouteFallback';
import { UserNavigation } from '@/components/molecules/UserNavigation/UserNavigation';
import { OrderReturnRequests } from '@/components/sections/OrderReturnRequests/OrderReturnRequests';
import { customerQueryOptions } from '@/lib/data/customer';
import { returnReasonsQueryOptions, returnsQueryOptions } from '@/lib/data/orders';
import { useSearchParams } from '@/lib/navigation';

export function ReturnsPage() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <ReturnsContent />
    </Suspense>
  );
}

function ReturnsContent() {
  const { data: returns } = useSuspenseQuery(returnsQueryOptions());
  const { data: returnReasons } = useSuspenseQuery(returnReasonsQueryOptions());
  const { data: user } = useSuspenseQuery(customerQueryOptions());
  const searchParams = useSearchParams();

  const page = searchParams.get('page') ?? undefined;
  const currentReturn = searchParams.get('return') ?? '';

  return (
    <main className="container">
      <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-4 md:gap-8">
        <UserNavigation />
        <div className="md:col-span-3">
          <h1 className="heading-md uppercase" data-testid="returns-heading">
            Returns
          </h1>
          <OrderReturnRequests
            returns={returns.order_return_requests.sort(
              (a, b) =>
                new Date(b.line_items[0].created_at).getTime() -
                new Date(a.line_items[0].created_at).getTime(),
            )}
            user={user}
            page={page ?? ''}
            currentReturn={currentReturn}
            returnReasons={returnReasons}
          />
        </div>
      </div>
    </main>
  );
}
