import { createFileRoute } from '@tanstack/react-router';

import { CategoriesPage, searchProductsQueryOptions } from '@/features/catalog';

export const Route = createFileRoute('/$locale/_main/categories')({
  loader: ({ context, params }) =>
    context.queryClient.ensureQueryData(
      searchProductsQueryOptions({ countryCode: params.locale, limit: 12 }),
    ),
  component: CategoriesPage,
});
