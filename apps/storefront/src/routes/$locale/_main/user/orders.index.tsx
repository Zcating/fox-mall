import { createFileRoute, redirect } from '@tanstack/react-router';

import { OrdersPage, customerQueryOptions, ordersQueryOptions } from '@/features/user';
import { ordersHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/user/orders/')({
  beforeLoad: async ({ context, params }) => {
    const customer = await context.queryClient.ensureQueryData(customerQueryOptions())
    if (!customer) throw redirect({ to: '/$locale/login', params, search: { sessionRequired: true } })
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(ordersQueryOptions()),
  head: ordersHead,
  component: OrdersPage,
});
