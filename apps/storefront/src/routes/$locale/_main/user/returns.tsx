import { createFileRoute, redirect } from '@tanstack/react-router';

import { ReturnsPage, customerQueryOptions } from '@/features/user';

export const Route = createFileRoute('/$locale/_main/user/returns')({
  beforeLoad: async ({ context, params }) => {
    const customer = await context.queryClient.ensureQueryData(customerQueryOptions())
    if (!customer) throw redirect({ to: '/$locale/login', params })
  },
  component: ReturnsPage,
});
