import type { HttpTypes } from '@medusajs/types';
import { createServerFn } from '@tanstack/react-start';
import { queryOptions } from '@tanstack/react-query';
import { listCategoriesImpl, getCategoryByHandleImpl } from './categories.server';
import { asServerResult } from './server-result';

const listCategoriesServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(listCategoriesImpl(...(data as Parameters<typeof listCategoriesImpl>))));

export const listCategories = (...args: Parameters<typeof listCategoriesImpl>) =>
  listCategoriesServer({ data: args as unknown[] }) as ReturnType<typeof listCategoriesImpl>;

const getCategoryByHandleServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(getCategoryByHandleImpl(...(data as Parameters<typeof getCategoryByHandleImpl>))));

export const getCategoryByHandle = (...args: Parameters<typeof getCategoryByHandleImpl>) =>
  getCategoryByHandleServer({ data: args as unknown[] }) as ReturnType<typeof getCategoryByHandleImpl>;

export const categoriesQueryKey = (query?: Record<string, unknown>) =>
  ['storefront', 'categories', query ?? null] as const;

export const categoriesQueryOptions = (query?: Record<string, unknown>) =>
  queryOptions({
    queryKey: categoriesQueryKey(query),
    queryFn: () => listCategories({ query }),
    staleTime: 5 * 60_000,
  });

export const categoryQueryOptions = (handle: string) =>
  queryOptions({
    queryKey: ['storefront', 'category', handle],
    queryFn: () => getCategoryByHandle(handle),
    staleTime: 5 * 60_000,
  });

// Medusa's `/store/products?category_id=` filters by the exact category only —
// it does not walk into descendants. To make a parent category page list every
// product beneath it, collect the whole subtree of ids and pass them all.
export const collectCategorySubtreeIds = (
  category: Pick<HttpTypes.StoreProductCategory, 'id' | 'category_children'>
): string[] => {
  const ids = [category.id];
  for (const child of category.category_children ?? []) {
    ids.push(...collectCategorySubtreeIds(child));
  }
  return ids;
};
