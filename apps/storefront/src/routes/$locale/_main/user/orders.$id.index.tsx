import { createFileRoute, redirect } from '@tanstack/react-router';

import { OrderDetailPage, customerQueryOptions, orderGroupQueryOptions } from '@/features/user';
import { orderDetailHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/user/orders/$id/')({
  beforeLoad: async ({ context, params }) => {
    const customer = await context.queryClient.ensureQueryData(customerQueryOptions())
    if (!customer) throw redirect({ to: '/$locale/login', params, search: { sessionRequired: true } })
  },
  loader: ({ context, params }) => context.queryClient.ensureQueryData(orderGroupQueryOptions(params.id)),
  head: ({ loaderData }) => orderDetailHead(loaderData),
  component: OrderDetailPage,
});
