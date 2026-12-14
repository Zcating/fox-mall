import { createFileRoute, redirect } from '@tanstack/react-router';

import { OrderReturnPage, customerQueryOptions } from '@/features/user';
import { orderReturnHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/user/orders/$id/return')({
  beforeLoad: async ({ context, params }) => {
    const customer = await context.queryClient.ensureQueryData(customerQueryOptions())
    if (!customer) throw redirect({ to: '/$locale/login', params, search: { sessionRequired: true } })
  },
  head: orderReturnHead,
  component: OrderReturnPage,
});
