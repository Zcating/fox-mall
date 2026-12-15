import Medusa from '@medusajs/js-sdk'

const backendUrl = process.env.MEDUSA_BACKEND_URL ?? 'http://localhost:8010'
const publishableKey =
  process.env.MEDUSA_PUBLISHABLE_KEY ??
  process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ??
  ''

export const medusaJsSdk = new Medusa({
  baseUrl: backendUrl,
  publishableKey,
})

export type JsSdkProbeResult = {
  ok: boolean
  count: number
  firstTitle: string | null
  error: string | null
}

export async function probeJsSdk(): Promise<JsSdkProbeResult> {
  try {
    const { products, count } = await medusaJsSdk.store.product.list({
      limit: 3,
      fields: 'id,title',
    } as never)

    return {
      ok: true,
      count,
      firstTitle: products[0]?.title ?? null,
      error: null,
    }
  } catch (error) {
    return {
      ok: false,
      count: 0,
      firstTitle: null,
      error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    }
  }
}
