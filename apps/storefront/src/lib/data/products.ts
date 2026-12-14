import { createServerFn } from '@tanstack/react-start';
import { queryOptions } from '@tanstack/react-query';
import type { ProductSearchParams } from './products.server';
import { getSearchFacetsImpl, listProductsImpl, searchProductsImpl } from './products.server';
import { asServerResult } from './server-result';

const getSearchFacetsServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(getSearchFacetsImpl(...(data as Parameters<typeof getSearchFacetsImpl>))));

export const getSearchFacets = (...args: Parameters<typeof getSearchFacetsImpl>) =>
  getSearchFacetsServer({ data: args as unknown[] }) as ReturnType<typeof getSearchFacetsImpl>;

const listProductsServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(listProductsImpl(...(data as Parameters<typeof listProductsImpl>))));

export const listProducts = (...args: Parameters<typeof listProductsImpl>) =>
  listProductsServer({ data: args as unknown[] }) as ReturnType<typeof listProductsImpl>;

const searchProductsServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(searchProductsImpl(...(data as Parameters<typeof searchProductsImpl>))));

export const searchProducts = (...args: Parameters<typeof searchProductsImpl>) =>
  searchProductsServer({ data: args as unknown[] }) as ReturnType<typeof searchProductsImpl>;

export const productDetailQueryOptions = (handle: string, countryCode: string) =>
  queryOptions({
    queryKey: ['storefront', 'product', countryCode, handle],
    queryFn: () =>
      listProducts({ countryCode, queryParams: { handle: [handle], limit: 1 } }).then(
        ({ response }) => response.products[0] ?? null,
      ),
    staleTime: 30_000,
  });

export const productsQueryOptions = (params: Parameters<typeof listProducts>[0]) =>
  queryOptions({
    queryKey: ['storefront', 'products', params],
    queryFn: () => listProducts(params),
    staleTime: 30_000,
  });

export const searchFacetsQueryOptions = () =>
  queryOptions({
    queryKey: ['storefront', 'search-facets'],
    queryFn: () => getSearchFacets(),
    staleTime: 5 * 60_000,
  });

export const searchProductsQueryOptions = (params: ProductSearchParams) =>
  queryOptions({
    queryKey: ['storefront', 'search-products', params],
    queryFn: () => searchProducts(params),
    staleTime: 30_000,
  });
