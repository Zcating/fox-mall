import { queryOptions } from '@tanstack/react-query'

import { countryCodesOf, listRegions } from '@/server/regions'

export function regionsQueryKey() {
  return ['regions'] as const
}

export function regionsQueryOptions() {
  return queryOptions({
    queryKey: regionsQueryKey(),
    queryFn: () => listRegions(),
    staleTime: 5 * 60_000,
  })
}

export async function loadCountryCodes(queryClient: {
  ensureQueryData: (options: ReturnType<typeof regionsQueryOptions>) => Promise<Awaited<ReturnType<typeof listRegions>>>
}) {
  const regions = await queryClient.ensureQueryData(regionsQueryOptions())
  return countryCodesOf(regions)
}
