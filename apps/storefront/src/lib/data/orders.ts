import { createServerFn } from '@tanstack/react-start';
import { queryOptions } from '@tanstack/react-query';
import { retrieveOrderGroupImpl, retrieveOrderImpl, createReturnRequestImpl, getReturnsImpl, retriveReturnMethodsImpl, listOrdersImpl, createTransferRequestImpl, acceptTransferRequestImpl, declineTransferRequestImpl, retrieveReturnReasonsImpl } from './orders.server';
import { asServerResult } from './server-result';

const retrieveOrderGroupServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(retrieveOrderGroupImpl(...(data as Parameters<typeof retrieveOrderGroupImpl>))));

export const retrieveOrderGroup = (...args: Parameters<typeof retrieveOrderGroupImpl>) =>
  retrieveOrderGroupServer({ data: args as unknown[] }) as ReturnType<typeof retrieveOrderGroupImpl>;

const retrieveOrderServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(retrieveOrderImpl(...(data as Parameters<typeof retrieveOrderImpl>))));

export const retrieveOrder = (...args: Parameters<typeof retrieveOrderImpl>) =>
  retrieveOrderServer({ data: args as unknown[] }) as ReturnType<typeof retrieveOrderImpl>;

const createReturnRequestServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(createReturnRequestImpl(...(data as Parameters<typeof createReturnRequestImpl>))));

export const createReturnRequest = (...args: Parameters<typeof createReturnRequestImpl>) =>
  createReturnRequestServer({ data: args as unknown[] }) as ReturnType<typeof createReturnRequestImpl>;

const getReturnsServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(getReturnsImpl(...(data as Parameters<typeof getReturnsImpl>))));

export const getReturns = (...args: Parameters<typeof getReturnsImpl>) =>
  getReturnsServer({ data: args as unknown[] }) as ReturnType<typeof getReturnsImpl>;

const retriveReturnMethodsServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(retriveReturnMethodsImpl(...(data as Parameters<typeof retriveReturnMethodsImpl>))));

export const retriveReturnMethods = (...args: Parameters<typeof retriveReturnMethodsImpl>) =>
  retriveReturnMethodsServer({ data: args as unknown[] }) as ReturnType<typeof retriveReturnMethodsImpl>;

const listOrdersServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(listOrdersImpl(...(data as Parameters<typeof listOrdersImpl>))));

export const listOrders = (...args: Parameters<typeof listOrdersImpl>) =>
  listOrdersServer({ data: args as unknown[] }) as ReturnType<typeof listOrdersImpl>;

const acceptTransferRequestServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(acceptTransferRequestImpl(...(data as Parameters<typeof acceptTransferRequestImpl>))));

export const acceptTransferRequest = (...args: Parameters<typeof acceptTransferRequestImpl>) =>
  acceptTransferRequestServer({ data: args as unknown[] }) as ReturnType<typeof acceptTransferRequestImpl>;

const declineTransferRequestServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(declineTransferRequestImpl(...(data as Parameters<typeof declineTransferRequestImpl>))));

export const declineTransferRequest = (...args: Parameters<typeof declineTransferRequestImpl>) =>
  declineTransferRequestServer({ data: args as unknown[] }) as ReturnType<typeof declineTransferRequestImpl>;

const retrieveReturnReasonsServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(retrieveReturnReasonsImpl(...(data as Parameters<typeof retrieveReturnReasonsImpl>))));

export const retrieveReturnReasons = (...args: Parameters<typeof retrieveReturnReasonsImpl>) =>
  retrieveReturnReasonsServer({ data: args as unknown[] }) as ReturnType<typeof retrieveReturnReasonsImpl>;

const createTransferRequestServer = createServerFn({ method: 'POST' })
  .validator((input: unknown) => input)
  .handler(({ data }) => asServerResult(createTransferRequestImpl(data as FormData)));

export const createTransferRequest = (formData: FormData) => createTransferRequestServer({ data: formData });

export const orderQueryOptions = (id: string) =>
  queryOptions({
    queryKey: ['storefront', 'order', id],
    queryFn: () => retrieveOrder(id),
    staleTime: 0,
  });

export const orderGroupQueryOptions = (id: string) =>
  queryOptions({
    queryKey: ['storefront', 'order-group', id],
    queryFn: () => retrieveOrderGroup(id),
    staleTime: 0,
  });

export const ordersQueryOptions = (limit?: number, offset?: number) =>
  queryOptions({
    queryKey: ['storefront', 'orders', limit, offset],
    queryFn: () => listOrders(limit, offset),
    staleTime: 0,
  });

export const returnReasonsQueryOptions = () =>
  queryOptions({
    queryKey: ['storefront', 'return-reasons'],
    queryFn: () => retrieveReturnReasons(),
    staleTime: 5 * 60_000,
  });

export const returnMethodsQueryOptions = (orderId: string) =>
  queryOptions({
    queryKey: ['storefront', 'return-methods', orderId],
    queryFn: () => retriveReturnMethods(orderId),
    staleTime: 0,
  });

export const returnsQueryOptions = () =>
  queryOptions({
    queryKey: ['storefront', 'returns'],
    queryFn: () => getReturns(),
    staleTime: 0,
  });
