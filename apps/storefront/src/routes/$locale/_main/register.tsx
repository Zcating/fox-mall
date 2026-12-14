import { createFileRoute, redirect } from '@tanstack/react-router';

import { RegisterPage, customerQueryOptions } from '@/features/auth';
import { registerHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/register')({
  beforeLoad: async ({ context, params }) => {
    const customer = await context.queryClient.ensureQueryData(customerQueryOptions())
    if (customer) throw redirect({ to: '/$locale/user', params })
  },
  head: registerHead,
  component: RegisterPage,
});
