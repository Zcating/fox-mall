import { createFileRoute } from '@tanstack/react-router';

import { CartPage } from '@/features/cart';

export const Route = createFileRoute('/$locale/_main/cart')({
  component: CartPage,
});
