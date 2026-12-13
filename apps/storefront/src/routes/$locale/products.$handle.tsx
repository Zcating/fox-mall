import { createFileRoute } from '@tanstack/react-router'

import { ProductDetailPage, productDetailQueryOptions } from '@/features/catalog'

export const Route = createFileRoute('/$locale/products/$handle')({
  loader: ({ context, params }) =>
    context.queryClient.ensureQueryData(productDetailQueryOptions(params.handle)),
  component: ProductDetailPage,
})
