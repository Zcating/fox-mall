import { createFileRoute, notFound } from '@tanstack/react-router';

import { SellerPage, sellerQueryOptions } from '@/features/seller';

export const Route = createFileRoute('/$locale/_main/sellers/$handle')({
  loader: async ({ context, params }) => {
    const seller = await context.queryClient.ensureQueryData(sellerQueryOptions(params.handle))
    if (!seller) throw notFound()
  },
  component: SellerPage,
});
