import { createFileRoute } from '@tanstack/react-router'

import { CatalogIndexPage, productListQueryOptions } from '@/features/catalog'

export const Route = createFileRoute('/$locale/')({
  loader: ({ context }) => context.queryClient.ensureQueryData(productListQueryOptions()),
  component: CatalogIndexPage,
})
