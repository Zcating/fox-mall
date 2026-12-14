import { createFileRoute, notFound } from '@tanstack/react-router';

import { CollectionPage, collectionQueryOptions } from '@/features/catalog';
import { collectionHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/collections/$handle')({
  loader: async ({ context, params }) => {
    const collection = await context.queryClient.ensureQueryData(collectionQueryOptions(params.handle))
    if (!collection) throw notFound()
    return collection
  },
  head: ({ loaderData }) => collectionHead(loaderData),
  component: CollectionPage,
});
