import { createFileRoute, redirect } from '@tanstack/react-router';

import { LocaleShell, cartQueryOptions, listCountryCodes } from '@/features/shell';

export const Route = createFileRoute('/$locale')({
  loader: async ({ context, params }) => {
    const countryCodes = await listCountryCodes();
    if (!countryCodes.includes(params.locale)) {
      throw redirect({ to: '/' });
    }
    return context.queryClient.ensureQueryData(cartQueryOptions());
  },
  component: LocaleShell,
});
