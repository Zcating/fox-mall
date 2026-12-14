import { createFileRoute } from '@tanstack/react-router';

import { CartPage } from '@/features/cart';
import { cartHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/cart')({
  head: cartHead,
  component: CartPage,
});
