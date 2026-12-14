import { createFileRoute, redirect } from '@tanstack/react-router';

import { MessagesPage, customerQueryOptions } from '@/features/user';
import { messagesHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/user/messages')({
  beforeLoad: async ({ context, params }) => {
    const customer = await context.queryClient.ensureQueryData(customerQueryOptions())
    if (!customer) throw redirect({ to: '/$locale/login', params, search: { sessionRequired: true } })
  },
  head: messagesHead,
  component: MessagesPage,
});
