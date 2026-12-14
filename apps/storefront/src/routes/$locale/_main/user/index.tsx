import { createFileRoute, redirect } from '@tanstack/react-router';

import { UserPage, customerQueryOptions } from '@/features/user';
import { accountHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/user/')({
  beforeLoad: async ({ context, params }) => {
    const customer = await context.queryClient.ensureQueryData(customerQueryOptions())
    if (!customer) throw redirect({ to: '/$locale/login', params, search: { sessionRequired: true } })
  },
  head: accountHead,
  component: UserPage,
});
