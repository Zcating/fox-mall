import { createClient, type InferClient } from '@fox-mall/client'
import type { Routes } from '@acme/api/_generated'

import '../styles/app.css'

const backendUrl = process.env.MEDUSA_BACKEND_URL ?? 'http://localhost:8010'
const publishableKey =
  process.env.MEDUSA_PUBLISHABLE_KEY ??
  process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ??
  ''

export const sdk: InferClient<Routes> = createClient({
  baseUrl: backendUrl,
  fetchOptions: {
    headers: {
      'x-publishable-api-key': publishableKey,
    },
  },
})

export function authorizationFromJwt(jwt: string | undefined): Record<string, string> {
  return jwt ? { authorization: `Bearer ${jwt}` } : {}
}
