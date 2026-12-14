import { createFileRoute, redirect } from '@tanstack/react-router';

import { UserRegisterPage, customerQueryOptions } from '@/features/user';

export const Route = createFileRoute('/$locale/_main/user/register')({
  beforeLoad: async ({ context, params }) => {
    const customer = await context.queryClient.ensureQueryData(customerQueryOptions())
    if (customer) throw redirect({ to: '/$locale/_main/user/', params })
  },
  component: UserRegisterPage,
});
