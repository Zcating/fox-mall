import { createServerFn } from '@tanstack/react-start';
import { queryOptions } from '@tanstack/react-query';
import { retrieveCartImpl, getOrSetCartImpl, updateCartImpl, addToCartImpl, updateLineItemImpl, deleteLineItemImpl, setShippingMethodImpl, initiatePaymentSessionImpl, applyPromotionsImpl, removeShippingMethodImpl, deletePromotionCodeImpl, setAddressesImpl, placeOrderImpl, updateRegionImpl, updateRegionWithValidationImpl, listCartOptionsImpl } from './cart.server';

const retrieveCartServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }: { data?: unknown[] }) => retrieveCartImpl(...((data ?? []) as Parameters<typeof retrieveCartImpl>)));

export const retrieveCart = (...args: Parameters<typeof retrieveCartImpl>) =>
  retrieveCartServer({ data: args as unknown[] }) as ReturnType<typeof retrieveCartImpl>;

const getOrSetCartServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => getOrSetCartImpl(...(data as Parameters<typeof getOrSetCartImpl>)));

export const getOrSetCart = (...args: Parameters<typeof getOrSetCartImpl>) =>
  getOrSetCartServer({ data: args as unknown[] }) as ReturnType<typeof getOrSetCartImpl>;

const updateCartServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => updateCartImpl(...(data as Parameters<typeof updateCartImpl>)));

export const updateCart = (...args: Parameters<typeof updateCartImpl>) =>
  updateCartServer({ data: args as unknown[] }) as ReturnType<typeof updateCartImpl>;

const addToCartServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => addToCartImpl(...(data as Parameters<typeof addToCartImpl>)));

export const addToCart = (...args: Parameters<typeof addToCartImpl>) =>
  addToCartServer({ data: args as unknown[] }) as ReturnType<typeof addToCartImpl>;

const updateLineItemServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => updateLineItemImpl(...(data as Parameters<typeof updateLineItemImpl>)));

export const updateLineItem = (...args: Parameters<typeof updateLineItemImpl>) =>
  updateLineItemServer({ data: args as unknown[] }) as ReturnType<typeof updateLineItemImpl>;

const deleteLineItemServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => deleteLineItemImpl(...(data as Parameters<typeof deleteLineItemImpl>)));

export const deleteLineItem = (...args: Parameters<typeof deleteLineItemImpl>) =>
  deleteLineItemServer({ data: args as unknown[] }) as ReturnType<typeof deleteLineItemImpl>;

const setShippingMethodServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => setShippingMethodImpl(...(data as Parameters<typeof setShippingMethodImpl>)));

export const setShippingMethod = (...args: Parameters<typeof setShippingMethodImpl>) =>
  setShippingMethodServer({ data: args as unknown[] }) as ReturnType<typeof setShippingMethodImpl>;

const initiatePaymentSessionServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => initiatePaymentSessionImpl(...(data as Parameters<typeof initiatePaymentSessionImpl>)));

export const initiatePaymentSession = (...args: Parameters<typeof initiatePaymentSessionImpl>) =>
  initiatePaymentSessionServer({ data: args as unknown[] }) as ReturnType<typeof initiatePaymentSessionImpl>;

const applyPromotionsServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => applyPromotionsImpl(...(data as Parameters<typeof applyPromotionsImpl>)));

export const applyPromotions = (...args: Parameters<typeof applyPromotionsImpl>) =>
  applyPromotionsServer({ data: args as unknown[] }) as ReturnType<typeof applyPromotionsImpl>;

const removeShippingMethodServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => removeShippingMethodImpl(...(data as Parameters<typeof removeShippingMethodImpl>)));

export const removeShippingMethod = (...args: Parameters<typeof removeShippingMethodImpl>) =>
  removeShippingMethodServer({ data: args as unknown[] }) as ReturnType<typeof removeShippingMethodImpl>;

const deletePromotionCodeServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => deletePromotionCodeImpl(...(data as Parameters<typeof deletePromotionCodeImpl>)));

export const deletePromotionCode = (...args: Parameters<typeof deletePromotionCodeImpl>) =>
  deletePromotionCodeServer({ data: args as unknown[] }) as ReturnType<typeof deletePromotionCodeImpl>;

const placeOrderServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => placeOrderImpl(...(data as Parameters<typeof placeOrderImpl>)));

export const placeOrder = (...args: Parameters<typeof placeOrderImpl>) =>
  placeOrderServer({ data: args as unknown[] }) as ReturnType<typeof placeOrderImpl>;

const updateRegionServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => updateRegionImpl(...(data as Parameters<typeof updateRegionImpl>)));

export const updateRegion = (...args: Parameters<typeof updateRegionImpl>) =>
  updateRegionServer({ data: args as unknown[] }) as ReturnType<typeof updateRegionImpl>;

const updateRegionWithValidationServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => updateRegionWithValidationImpl(...(data as Parameters<typeof updateRegionWithValidationImpl>)));

export const updateRegionWithValidation = (...args: Parameters<typeof updateRegionWithValidationImpl>) =>
  updateRegionWithValidationServer({ data: args as unknown[] }) as ReturnType<typeof updateRegionWithValidationImpl>;

const listCartOptionsServer = createServerFn({ method: 'POST' })
  .validator((input: unknown[]) => input)
  .handler(({ data }) => listCartOptionsImpl(...(data as Parameters<typeof listCartOptionsImpl>)));

export const listCartOptions = (...args: Parameters<typeof listCartOptionsImpl>) =>
  listCartOptionsServer({ data: args as unknown[] }) as ReturnType<typeof listCartOptionsImpl>;

const setAddressesServer = createServerFn({ method: 'POST' })
  .handler(({ data }: { data: FormData }) => setAddressesImpl(data));

export const setAddresses = (formData: FormData) => setAddressesServer({ data: formData });

export const cartQueryKey = () => ['storefront', 'cart'] as const;

export const cartQueryOptions = () =>
  queryOptions({
    queryKey: cartQueryKey(),
    queryFn: () => retrieveCart(),
    staleTime: 0,
  });
