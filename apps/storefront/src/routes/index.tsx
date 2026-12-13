import { createFileRoute } from '@tanstack/react-router'

import { CatalogIndexPage } from '@/features/catalog'
import { productListQueryOptions } from '@/features/catalog'

export const Route = createFileRoute('/')({
  loader: ({ context }) => context.queryClient.ensureQueryData(productListQueryOptions()),
  component: CatalogIndexPage,
})
