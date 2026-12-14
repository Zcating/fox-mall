import { createFileRoute } from '@tanstack/react-router';

import { CheckoutPage, cartQueryOptions } from '@/features/cart';
import { checkoutHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/checkout')({
  loader: ({ context }) => context.queryClient.ensureQueryData(cartQueryOptions()),
  head: checkoutHead,
  component: CheckoutPage,
});
