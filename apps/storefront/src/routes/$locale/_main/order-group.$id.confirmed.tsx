import { createFileRoute, notFound } from '@tanstack/react-router';

import { OrderGroupConfirmedPage, orderGroupQueryOptions } from '@/features/cart';

export const Route = createFileRoute('/$locale/_main/order-group/$id/confirmed')({
  loader: async ({ context, params }) => {
    try {
      await context.queryClient.ensureQueryData(orderGroupQueryOptions(params.id));
    } catch {
      throw notFound();
    }
  },
  component: OrderGroupConfirmedPage,
});
