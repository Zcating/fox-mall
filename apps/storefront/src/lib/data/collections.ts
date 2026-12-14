import { createServerFn } from '@tanstack/react-start';
import { queryOptions } from '@tanstack/react-query';
import { retrieveCollectionImpl, listCollectionsImpl, getCollectionByHandleImpl } from './collections.server';
import { asServerResult } from './server-result';

const retrieveCollectionServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(retrieveCollectionImpl(...(data as Parameters<typeof retrieveCollectionImpl>))));

export const retrieveCollection = (...args: Parameters<typeof retrieveCollectionImpl>) =>
  retrieveCollectionServer({ data: args as unknown[] }) as ReturnType<typeof retrieveCollectionImpl>;

const listCollectionsServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(listCollectionsImpl(...(data as Parameters<typeof listCollectionsImpl>))));

export const listCollections = (...args: Parameters<typeof listCollectionsImpl>) =>
  listCollectionsServer({ data: args as unknown[] }) as ReturnType<typeof listCollectionsImpl>;

const getCollectionByHandleServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(getCollectionByHandleImpl(...(data as Parameters<typeof getCollectionByHandleImpl>))));

export const getCollectionByHandle = (...args: Parameters<typeof getCollectionByHandleImpl>) =>
  getCollectionByHandleServer({ data: args as unknown[] }) as ReturnType<typeof getCollectionByHandleImpl>;

export const collectionQueryOptions = (handle: string) =>
  queryOptions({
    queryKey: ['storefront', 'collection', handle],
    queryFn: () => getCollectionByHandle(handle),
    staleTime: 5 * 60_000,
  });
