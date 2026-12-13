import { useSuspenseQuery } from '@tanstack/react-query'

import { sdkProbeQueryOptions } from '../lib/queries'

export function SdkProbePage() {
  const { data } = useSuspenseQuery(sdkProbeQueryOptions())

  return (
    <main className="spike-page">
      <h1>@medusajs/js-sdk probe</h1>
      <pre data-probe-result>{JSON.stringify(data, null, 2)}</pre>
    </main>
  )
}
