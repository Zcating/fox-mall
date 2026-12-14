import { createFileRoute, redirect } from '@tanstack/react-router';

import { MessagesPage, customerQueryOptions } from '@/features/user';

export const Route = createFileRoute('/$locale/_main/user/messages')({
  beforeLoad: async ({ context, params }) => {
    const customer = await context.queryClient.ensureQueryData(customerQueryOptions())
    if (!customer) throw redirect({ to: '/$locale/_main/login', params })
  },
  component: MessagesPage,
});
