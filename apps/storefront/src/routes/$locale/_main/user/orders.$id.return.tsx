import { createFileRoute } from '@tanstack/react-router';

import { OrderReturnPage } from '@/features/user';

export const Route = createFileRoute('/$locale/_main/user/orders/$id/return')({
  component: OrderReturnPage,
});
