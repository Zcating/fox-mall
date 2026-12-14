import { createFileRoute } from '@tanstack/react-router';

import { OrderGroupConfirmedPage, orderGroupQueryOptions } from '@/features/cart';

export const Route = createFileRoute('/$locale/_main/order-group/$id/confirmed')({
  loader: ({ context, params }) => context.queryClient.ensureQueryData(orderGroupQueryOptions(params.id)),
  component: OrderGroupConfirmedPage,
});
