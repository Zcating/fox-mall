import { createFileRoute } from '@tanstack/react-router';

import { OrderConfirmedPage, orderQueryOptions } from '@/features/cart';

export const Route = createFileRoute('/$locale/_main/order/$id/confirmed')({
  loader: ({ context, params }) => context.queryClient.ensureQueryData(orderQueryOptions(params.id)),
  component: OrderConfirmedPage,
});
