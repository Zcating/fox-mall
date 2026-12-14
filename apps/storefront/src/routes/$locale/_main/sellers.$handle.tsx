import { createFileRoute, notFound } from '@tanstack/react-router';

import { SellerPage, sellerQueryOptions } from '@/features/seller';
import { sellerHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/sellers/$handle')({
  loader: async ({ context, params }) => {
    const seller = await context.queryClient.ensureQueryData(sellerQueryOptions(params.handle))
    if (!seller) throw notFound()
    return seller
  },
  head: ({ loaderData }) => sellerHead(loaderData),
  component: SellerPage,
});
