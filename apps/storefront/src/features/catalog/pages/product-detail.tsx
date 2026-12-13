import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, useParams } from '@tanstack/react-router'

import { productDetailQueryOptions } from '../lib/queries'

export function ProductDetailPage() {
  const { handle, locale } = useParams({ from: '/$locale/products/$handle' })
  const { data } = useSuspenseQuery(productDetailQueryOptions(handle))

  return (
    <main className="spike-page">
      <h1>{data?.title ?? 'Product not found'}</h1>
      <p>handle: {handle}</p>
      <Link to="/$locale" params={{ locale }}>
        back to catalog
      </Link>
    </main>
  )
}
