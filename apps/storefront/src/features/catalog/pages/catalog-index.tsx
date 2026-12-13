import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'

import { productListQueryOptions } from '../lib/queries'

export function CatalogIndexPage() {
  const { data } = useSuspenseQuery(productListQueryOptions())

  return (
    <main className="spike-page">
      <h1>fox-mall storefront spike</h1>
      <p>
        {data.count} products, SSR via createServerFn → @fox-mall/client
        {data.authenticated ? ' (signed in)' : ''}
      </p>
      <ul>
        {data.products.map(product => (
          <li key={product.id}>
            <Link
              to="/products/$handle"
              params={{ handle: product.handle }}
            >
              {product.title}
            </Link>
          </li>
        ))}
      </ul>
    </main>
  )
}
