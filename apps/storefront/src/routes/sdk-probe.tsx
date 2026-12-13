import { createFileRoute } from '@tanstack/react-router'

import { SdkProbePage, sdkProbeQueryOptions } from '@/features/spike'

export const Route = createFileRoute('/sdk-probe')({
  loader: ({ context }) => context.queryClient.ensureQueryData(sdkProbeQueryOptions()),
  component: SdkProbePage,
})
