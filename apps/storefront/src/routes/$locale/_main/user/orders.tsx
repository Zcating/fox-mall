import { createFileRoute, redirect } from '@tanstack/react-router';

import { OrdersPage, customerQueryOptions, ordersQueryOptions } from '@/features/user';

export const Route = createFileRoute('/$locale/_main/user/orders')({
  beforeLoad: async ({ context, params }) => {
    const customer = await context.queryClient.ensureQueryData(customerQueryOptions())
    if (!customer) throw redirect({ to: '/$locale/_main/login', params })
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(ordersQueryOptions()),
  component: OrdersPage,
});
