import { Outlet, createFileRoute, notFound } from '@tanstack/react-router'

import { loadCountryCodes } from '@/features/regions'

export const Route = createFileRoute('/$locale')({
  beforeLoad: async ({ context, params }) => {
    const countryCodes = await loadCountryCodes(context.queryClient)

    if (!countryCodes.includes(params.locale)) {
      throw notFound()
    }
  },
  component: LocaleLayout,
})

export function LocaleLayout() {
  return <Outlet />
}
