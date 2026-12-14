import { createFileRoute, redirect } from '@tanstack/react-router';

import { listCountryCodes } from '@/features/regions';

export const Route = createFileRoute('/')({
  beforeLoad: async () => {
    const countryCodes = await listCountryCodes();
    const fallback = process.env.NEXT_PUBLIC_DEFAULT_REGION || process.env.DEFAULT_REGION;

    throw redirect({
      to: '/$locale',
      params: { locale: fallback && countryCodes.includes(fallback) ? fallback : countryCodes[0] },
      statusCode: 307,
    });
  },
});
