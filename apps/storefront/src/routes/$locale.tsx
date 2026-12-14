import { createFileRoute, redirect } from '@tanstack/react-router';

import { LocaleShell, cartQueryOptions, listCountryCodes } from '@/features/shell';

export const Route = createFileRoute('/$locale')({
  loader: ({ context }) => context.queryClient.ensureQueryData(cartQueryOptions()),
  beforeLoad: async ({ params }) => {
    const countryCodes = await listCountryCodes()
    if (!countryCodes.includes(params.locale)) {
      throw redirect({ to: '/' })
    }
  },
  component: LocaleShell,
});
