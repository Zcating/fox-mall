import { createServerFn } from '@tanstack/react-start';
import { queryOptions } from '@tanstack/react-query';
import { listCartPaymentMethodsImpl } from './payment.server';
import { asServerResult } from './server-result';

const listCartPaymentMethodsServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(listCartPaymentMethodsImpl(...(data as Parameters<typeof listCartPaymentMethodsImpl>))));

export const listCartPaymentMethods = (...args: Parameters<typeof listCartPaymentMethodsImpl>) =>
  listCartPaymentMethodsServer({ data: args as unknown[] }) as ReturnType<typeof listCartPaymentMethodsImpl>;

export const paymentMethodsQueryOptions = (regionId: string) =>
  queryOptions({
    queryKey: ['storefront', 'payment-methods', regionId],
    queryFn: () => listCartPaymentMethods(regionId),
    staleTime: 5 * 60_000,
  });
