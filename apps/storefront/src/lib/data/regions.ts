import { createServerFn } from '@tanstack/react-start';
import { queryOptions } from '@tanstack/react-query';
import { listRegionsImpl, retrieveRegionImpl, getRegionImpl, listCountryCodesImpl } from './regions.server';

const listRegionsServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }: { data?: unknown[] }) => listRegionsImpl(...((data ?? []) as Parameters<typeof listRegionsImpl>)));

export const listRegions = (...args: Parameters<typeof listRegionsImpl>) =>
  listRegionsServer({ data: args as unknown[] }) as ReturnType<typeof listRegionsImpl>;

const retrieveRegionServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => retrieveRegionImpl(...(data as Parameters<typeof retrieveRegionImpl>)));

export const retrieveRegion = (...args: Parameters<typeof retrieveRegionImpl>) =>
  retrieveRegionServer({ data: args as unknown[] }) as ReturnType<typeof retrieveRegionImpl>;

const getRegionServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => getRegionImpl(...(data as Parameters<typeof getRegionImpl>)));

export const getRegion = (...args: Parameters<typeof getRegionImpl>) =>
  getRegionServer({ data: args as unknown[] }) as ReturnType<typeof getRegionImpl>;

const listCountryCodesServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => listCountryCodesImpl(...(data as Parameters<typeof listCountryCodesImpl>)));

export const listCountryCodes = (...args: Parameters<typeof listCountryCodesImpl>) =>
  listCountryCodesServer({ data: args as unknown[] }) as ReturnType<typeof listCountryCodesImpl>;

export const regionsQueryKey = () => ['storefront', 'regions'] as const;

export const regionsQueryOptions = () =>
  queryOptions({
    queryKey: regionsQueryKey(),
    queryFn: () => listRegions(),
    staleTime: 5 * 60_000,
  });

export const regionQueryOptions = (countryCode: string) =>
  queryOptions({
    queryKey: ['storefront', 'region', countryCode],
    queryFn: () => getRegion(countryCode),
    staleTime: 5 * 60_000,
  });
