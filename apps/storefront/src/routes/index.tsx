import { createFileRoute, redirect } from '@tanstack/react-router'

import { loadCountryCodes } from '@/features/regions'

export const Route = createFileRoute('/')({
  beforeLoad: async ({ context }) => {
    const countryCodes = await loadCountryCodes(context.queryClient)
    const fallback = process.env.DEFAULT_REGION

    throw redirect({
      to: '/$locale',
      params: { locale: fallback && countryCodes.includes(fallback) ? fallback : countryCodes[0] },
      statusCode: 307,
    })
  },
})
