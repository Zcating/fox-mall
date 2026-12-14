import { createFileRoute } from '@tanstack/react-router';

import { MainLayout, regionsQueryOptions, categoriesQueryOptions, customerQueryOptions } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main')({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(regionsQueryOptions()),
      context.queryClient.ensureQueryData(categoriesQueryOptions({ include_ancestors_tree: true })),
      context.queryClient.ensureQueryData(customerQueryOptions()),
    ]),
  component: MainLayout,
});
