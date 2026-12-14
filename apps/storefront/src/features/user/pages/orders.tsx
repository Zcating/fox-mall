import { useSuspenseQuery } from '@tanstack/react-query';
import { isEmpty } from 'lodash';
import { Suspense } from 'react';

import { LoginForm } from '@/components/molecules/LoginForm/LoginForm';
import { ParcelAccordion } from '@/components/molecules/ParcelAccordion/ParcelAccordion';
import { RouteFallback } from '@/components/molecules/RouteFallback/RouteFallback';
import { UserNavigation } from '@/components/molecules/UserNavigation/UserNavigation';
import { OrdersPagination } from '@/components/organisms/OrdersPagination/OrdersPagination';
import { customerQueryOptions } from '@/lib/data/customer';
import { ordersQueryOptions } from '@/lib/data/orders';
import { useSearchParams } from '@/lib/navigation';

const LIMIT = 10;

export function OrdersPage() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <OrdersContent />
    </Suspense>
  );
}

function OrdersContent() {
  const { data: user } = useSuspenseQuery(customerQueryOptions());
  const { data: orders } = useSuspenseQuery(ordersQueryOptions());
  const searchParams = useSearchParams();

  if (!user) return <LoginForm />;

  const pages = Math.ceil(orders.length / LIMIT);
  const currentPage = Number(searchParams.get('page')) || 1;
  const offset = (currentPage - 1) * LIMIT;

  const orderGroupsGrouped = orders.reduce<Record<string, typeof orders>>((acc, order) => {
    const orderGroupId = order.order_group?.id ?? order.id;
    if (!acc[orderGroupId]) {
      acc[orderGroupId] = [];
    }
    acc[orderGroupId].push(order);
    return acc;
  }, {});

  const orderGroups = Object.entries(orderGroupsGrouped).map(([orderGroupId, groupOrders]) => {
    const firstOrder = groupOrders[0];
    const orderGroup = firstOrder.order_group;

    return {
      id: orderGroupId,
      orders: groupOrders,
      created_at: orderGroup?.created_at ?? firstOrder.created_at,
      display_id: orderGroup?.display_id ?? firstOrder.display_id,
      total: groupOrders.reduce((sum, order) => sum + order.total, 0),
      currency_code: firstOrder.currency_code,
    };
  });

  const processedOrders = orderGroups.slice(offset, offset + LIMIT);

  return (
    <main className="container" data-testid="orders-page">
      <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-4 md:gap-8">
        <UserNavigation />
        <div className="space-y-8 md:col-span-3" data-testid="orders-container">
          <h1 className="heading-md uppercase">Orders</h1>
          {isEmpty(orders) ? (
            <div className="text-center" data-testid="orders-empty-state">
              <h3 className="heading-lg uppercase text-primary" data-testid="no-orders-heading">
                No orders
              </h3>
              <p className="mt-2 text-lg text-secondary" data-testid="no-orders-description">
                You haven&apos;t placed any order yet. Once you place an order, it will appear here.
              </p>
            </div>
          ) : (
            <>
              <div className="w-full max-w-full" data-testid="orders-list">
                {processedOrders.map((orderGroup) => (
                  <ParcelAccordion
                    key={orderGroup.id}
                    orderId={orderGroup.id}
                    orderDisplayId={`#${orderGroup.display_id}`}
                    createdAt={orderGroup.created_at}
                    total={orderGroup.total}
                    orders={orderGroup.orders}
                    currency_code={orderGroup.currency_code}
                  />
                ))}
              </div>
              <OrdersPagination pages={pages} />
            </>
          )}
        </div>
      </div>
    </main>
  );
}
