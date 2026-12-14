import { createFileRoute, notFound } from '@tanstack/react-router';

import { OrderConfirmedPage, orderQueryOptions } from '@/features/cart';
import { orderConfirmedHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/order/$id/confirmed')({
  loader: async ({ context, params }) => {
    try {
      await context.queryClient.ensureQueryData(orderQueryOptions(params.id));
    } catch {
      throw notFound();
    }
  },
  head: orderConfirmedHead,
  component: OrderConfirmedPage,
});
