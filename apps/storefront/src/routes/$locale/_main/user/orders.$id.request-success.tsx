import { createFileRoute, redirect } from '@tanstack/react-router';

import { OrderRequestSuccessPage, customerQueryOptions } from '@/features/user';
import { orderReturnSuccessHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/user/orders/$id/request-success')({
  beforeLoad: async ({ context, params }) => {
    const customer = await context.queryClient.ensureQueryData(customerQueryOptions())
    if (!customer) throw redirect({ to: '/$locale/login', params, search: { sessionRequired: true } })
  },
  head: orderReturnSuccessHead,
  component: OrderRequestSuccessPage,
});
