import { createFileRoute, notFound } from '@tanstack/react-router';

import { OrderGroupConfirmedPage, orderGroupQueryOptions } from '@/features/cart';
import { orderGroupConfirmedHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/order-group/$id/confirmed')({
  loader: async ({ context, params }) => {
    try {
      await context.queryClient.ensureQueryData(orderGroupQueryOptions(params.id));
    } catch {
      throw notFound();
    }
  },
  head: orderGroupConfirmedHead,
  component: OrderGroupConfirmedPage,
});
