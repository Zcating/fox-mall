import { createFileRoute, redirect } from '@tanstack/react-router';

import { AddressesPage, customerQueryOptions } from '@/features/user';
import { addressesHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/user/addresses')({
  beforeLoad: async ({ context, params }) => {
    const customer = await context.queryClient.ensureQueryData(customerQueryOptions())
    if (!customer) throw redirect({ to: '/$locale/login', params, search: { sessionRequired: true } })
  },
  head: addressesHead,
  component: AddressesPage,
});
