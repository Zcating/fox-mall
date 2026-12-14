import { createFileRoute, redirect } from '@tanstack/react-router';

import { LoginPage, customerQueryOptions } from '@/features/auth';
import { loginHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/login')({
  beforeLoad: async ({ context, params }) => {
    const customer = await context.queryClient.ensureQueryData(customerQueryOptions())
    if (customer) throw redirect({ to: '/$locale/user', params })
  },
  head: loginHead,
  component: LoginPage,
});
