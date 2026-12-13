import { queryOptions } from '@tanstack/react-query'

import { listProducts, retrieveProduct } from '@/server/products'

export function productListQueryKey() {
  return ['catalog', 'products'] as const
}

export function productListQueryOptions() {
  return queryOptions({
    queryKey: productListQueryKey(),
    queryFn: () => listProducts(),
    staleTime: 30_000,
  })
}

export function productDetailQueryKey(handle: string) {
  return ['catalog', 'product', handle] as const
}

export function productDetailQueryOptions(handle: string) {
  return queryOptions({
    queryKey: productDetailQueryKey(handle),
    queryFn: () => retrieveProduct({ data: handle }),
    staleTime: 30_000,
  })
}
