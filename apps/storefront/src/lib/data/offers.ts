import { createServerFn } from '@tanstack/react-start';
import { queryOptions } from '@tanstack/react-query';
import { listOffersImpl, retrieveOfferImpl } from './offers.server';
import { asServerResult } from './server-result';

const listOffersServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(listOffersImpl(...(data as Parameters<typeof listOffersImpl>))));

export const listOffers = (...args: Parameters<typeof listOffersImpl>) =>
  listOffersServer({ data: args as unknown[] }) as ReturnType<typeof listOffersImpl>;

const retrieveOfferServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(retrieveOfferImpl(...(data as Parameters<typeof retrieveOfferImpl>))));

export const retrieveOffer = (...args: Parameters<typeof retrieveOfferImpl>) =>
  retrieveOfferServer({ data: args as unknown[] }) as ReturnType<typeof retrieveOfferImpl>;

export const offersQueryOptions = (params: {
  productId?: string;
  sellerId?: string;
  countryCode?: string;
  regionId?: string;
  limit?: number;
  offset?: number;
}) =>
  queryOptions({
    queryKey: ['storefront', 'offers', params],
    queryFn: () => listOffers(params),
    staleTime: 60_000,
  });
