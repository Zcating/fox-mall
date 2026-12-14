import { createFileRoute, redirect } from '@tanstack/react-router';

import { OrderDetailPage, customerQueryOptions, orderGroupQueryOptions } from '@/features/user';

export const Route = createFileRoute('/$locale/_main/user/orders/$id')({
  beforeLoad: async ({ context, params }) => {
    const customer = await context.queryClient.ensureQueryData(customerQueryOptions())
    if (!customer) throw redirect({ to: '/$locale/_main/login', params })
  },
  loader: ({ context, params }) => context.queryClient.ensureQueryData(orderGroupQueryOptions(params.id)),
  component: OrderDetailPage,
});
