import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, useParams } from '@tanstack/react-router'

import { productDetailQueryOptions } from '../lib/queries'

export function ProductDetailPage() {
  const { handle } = useParams({ from: '/products/$handle' })
  const { data } = useSuspenseQuery(productDetailQueryOptions(handle))

  return (
    <main className="spike-page">
      <h1>{data?.title ?? 'Product not found'}</h1>
      <p>handle: {handle}</p>
      <Link to="/">back to catalog</Link>
    </main>
  )
}
