import { createServerFn } from '@tanstack/react-start'

import { probeJsSdk, type JsSdkProbeResult } from './medusa-js-sdk.server'

export const runJsSdkProbe = createServerFn({ method: 'GET' }).handler(
  (): Promise<JsSdkProbeResult> => probeJsSdk(),
)
