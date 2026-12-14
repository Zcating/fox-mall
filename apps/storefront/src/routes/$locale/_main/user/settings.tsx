import { createFileRoute, redirect } from '@tanstack/react-router';

import { SettingsPage, customerQueryOptions } from '@/features/user';
import { settingsHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/user/settings')({
  beforeLoad: async ({ context, params }) => {
    const customer = await context.queryClient.ensureQueryData(customerQueryOptions())
    if (!customer) throw redirect({ to: '/$locale/login', params, search: { sessionRequired: true } })
  },
  head: settingsHead,
  component: SettingsPage,
});
