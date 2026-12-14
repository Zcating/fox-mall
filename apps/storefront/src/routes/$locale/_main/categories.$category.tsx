import { createFileRoute, notFound } from '@tanstack/react-router';

import { CategoryPage, categoryQueryOptions } from '@/features/catalog';
import { categoryHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/categories/$category')({
  loader: async ({ context, params }) => {
    const category = await context.queryClient.ensureQueryData(categoryQueryOptions(params.category))
    if (!category) throw notFound()
    return category
  },
  head: ({ loaderData }) => categoryHead(loaderData),
  component: CategoryPage,
});
