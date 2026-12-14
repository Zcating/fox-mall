import { createServerFn } from '@tanstack/react-start';
import { queryOptions } from '@tanstack/react-query';
import { listCartShippingMethodsImpl, calculatePriceForShippingOptionImpl } from './fulfillment.server';
import { asServerResult } from './server-result';

const listCartShippingMethodsServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(listCartShippingMethodsImpl(...(data as Parameters<typeof listCartShippingMethodsImpl>))));

export const listCartShippingMethods = (...args: Parameters<typeof listCartShippingMethodsImpl>) =>
  listCartShippingMethodsServer({ data: args as unknown[] }) as ReturnType<typeof listCartShippingMethodsImpl>;

const calculatePriceForShippingOptionServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(calculatePriceForShippingOptionImpl(...(data as Parameters<typeof calculatePriceForShippingOptionImpl>))));

export const calculatePriceForShippingOption = (...args: Parameters<typeof calculatePriceForShippingOptionImpl>) =>
  calculatePriceForShippingOptionServer({ data: args as unknown[] }) as ReturnType<typeof calculatePriceForShippingOptionImpl>;

export const shippingMethodsQueryOptions = (cartId: string, isReturn = false) =>
  queryOptions({
    queryKey: ['storefront', 'shipping-methods', cartId, isReturn],
    queryFn: () => listCartShippingMethods(cartId, isReturn),
    staleTime: 0,
  });
