import { createFileRoute } from '@tanstack/react-router';

import { CheckoutPage, cartQueryOptions } from '@/features/cart';

export const Route = createFileRoute('/$locale/checkout')({
  loader: ({ context }) => context.queryClient.ensureQueryData(cartQueryOptions()),
  component: CheckoutPage,
});
