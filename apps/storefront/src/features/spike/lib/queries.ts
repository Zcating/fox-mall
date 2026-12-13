import { queryOptions } from '@tanstack/react-query'

import { runJsSdkProbe } from '@/server/sdk-probe'

export function sdkProbeQueryKey() {
  return ['spike', 'js-sdk'] as const
}

export function sdkProbeQueryOptions() {
  return queryOptions({
    queryKey: sdkProbeQueryKey(),
    queryFn: () => runJsSdkProbe(),
    staleTime: 60_000,
  })
}
