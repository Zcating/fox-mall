import { createServerFn } from '@tanstack/react-start';
import { queryOptions } from '@tanstack/react-query';
import { getSellerByHandleImpl } from './seller.server';
import { asServerResult } from './server-result';

const getSellerByHandleServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(getSellerByHandleImpl(...(data as Parameters<typeof getSellerByHandleImpl>))));

export const getSellerByHandle = (...args: Parameters<typeof getSellerByHandleImpl>) =>
  getSellerByHandleServer({ data: args as unknown[] }) as ReturnType<typeof getSellerByHandleImpl>;

export const sellerQueryOptions = (handle: string) =>
  queryOptions({
    queryKey: ['storefront', 'seller', handle],
    queryFn: () => getSellerByHandle(handle),
    staleTime: 60_000,
  });
