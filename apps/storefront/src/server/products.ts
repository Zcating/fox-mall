import { createServerFn } from '@tanstack/react-start'
import { getCookie } from '@tanstack/react-start/server'

import { authorizationFromJwt, sdk } from './sdk.server'

export type StoreProduct = {
  id: string
  title: string
  handle: string
  thumbnail: string | null
}

export type ProductList = {
  products: StoreProduct[]
  count: number
  authenticated: boolean
}

export const listProducts = createServerFn({ method: 'GET' }).handler(
  async (): Promise<ProductList> => {
    const jwt = getCookie('_medusa_jwt')

    const response = (await sdk.store.products.query({
      limit: 12,
      fields: 'id,title,handle,thumbnail',
      fetchOptions: {
        cache: 'no-store',
        headers: authorizationFromJwt(jwt),
      },
    })) as unknown as { products: StoreProduct[]; count: number }

    return {
      products: response.products,
      count: response.count,
      authenticated: Boolean(jwt),
    }
  },
)

export const retrieveProduct = createServerFn({ method: 'GET' })
  .validator((handle: string) => handle)
  .handler(async ({ data: handle }): Promise<StoreProduct | null> => {
    const jwt = getCookie('_medusa_jwt')

    const response = (await sdk.store.products.query({
      handle,
      limit: 1,
      fields: 'id,title,handle,thumbnail',
      fetchOptions: {
        cache: 'no-store',
        headers: authorizationFromJwt(jwt),
      },
    })) as unknown as { products: StoreProduct[] }

    return response.products[0] ?? null
  })
