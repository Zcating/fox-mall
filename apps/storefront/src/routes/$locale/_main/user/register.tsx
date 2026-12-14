import { createFileRoute, redirect } from '@tanstack/react-router';

import { UserRegisterPage, customerQueryOptions } from '@/features/user';
import { userRegisterHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/user/register')({
  beforeLoad: async ({ context, params }) => {
    const customer = await context.queryClient.ensureQueryData(customerQueryOptions())
    if (!customer) throw redirect({ to: '/$locale/login', params, search: { sessionRequired: true } })
    throw redirect({ to: '/$locale/user', params })
  },
  head: userRegisterHead,
  component: UserRegisterPage,
});
