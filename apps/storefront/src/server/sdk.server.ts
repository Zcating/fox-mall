import { createClient, type InferClient } from '@fox-mall/client'

import '../styles/app.css'

type Routes = Record<string, unknown>

const backendUrl = process.env.MEDUSA_BACKEND_URL ?? 'http://localhost:9000'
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

export function authorizationFromJwt(jwt: string | undefined) {
  return jwt ? { authorization: `Bearer ${jwt}` } : {}
}
