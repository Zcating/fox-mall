import { createFileRoute, notFound } from '@tanstack/react-router';

import { ProductPage, productDetailQueryOptions } from '@/features/catalog';

export const Route = createFileRoute('/$locale/_main/products/$handle')({
  loader: async ({ context, params }) => {
    const product = await context.queryClient.ensureQueryData(
      productDetailQueryOptions(params.handle, params.locale),
    )
    if (!product) throw notFound()
  },
  component: ProductPage,
});
