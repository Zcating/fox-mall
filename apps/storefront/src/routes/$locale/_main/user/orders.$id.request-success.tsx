import { createFileRoute } from '@tanstack/react-router';

import { OrderRequestSuccessPage } from '@/features/user';

export const Route = createFileRoute('/$locale/_main/user/orders/$id/request-success')({
  component: OrderRequestSuccessPage,
});
