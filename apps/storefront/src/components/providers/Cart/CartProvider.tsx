import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PropsWithChildren, useCallback, useMemo, useState } from 'react';

import {
  addToCart as apiAddToCart,
  cartQueryKey,
  cartQueryOptions,
  deleteLineItem as apiDeleteLineItem,
  retrieveCart,
  updateLineItem as apiUpdateLineItem,
} from '@/lib/data/cart';
import { Cart, StoreCartLineItemOptimisticUpdate } from '@/types/cart';

import { AddToCartParams, CartContext, getOfferPendingKey } from './context';
import { CartDrawerProvider } from './drawer';

type OptimisticCartAction =
  | { type: 'add'; item?: StoreCartLineItemOptimisticUpdate; currencyCode: string }
  | { type: 'update'; lineId: string; quantity: number }
  | { type: 'remove'; lineId: string };

type LineItem = StoreCartLineItemOptimisticUpdate;

function getItemsSummaryValues(items: LineItem[]) {
  return items.reduce<{ item_subtotal: number; total: number; tax_total: number }>(
    (acc, item) => ({
      item_subtotal: acc.item_subtotal + (item.subtotal || 0),
      total: acc.total + (item.total || 0),
      tax_total: acc.tax_total + (item.tax_total || 0),
    }),
    { item_subtotal: 0, total: 0, tax_total: 0 },
  );
}

function scaleLine(item: LineItem, quantity: number): LineItem {
  const current = item.quantity || 0;
  const ratio = current > 0 ? quantity / current : 0;
  return {
    ...item,
    quantity,
    subtotal: (item.subtotal || 0) * ratio,
    total: (item.total || 0) * ratio,
    tax_total: (item.tax_total || 0) * ratio,
  };
}

function withItems(cart: Cart | null, items: LineItem[], currencyCode?: string): Cart {
  return {
    ...cart,
    ...getItemsSummaryValues(items),
    items,
    ...(currencyCode ? { currency_code: currencyCode } : {}),
  } as Cart;
}

function applyOptimisticAction(cart: Cart | null, action: OptimisticCartAction): Cart | null {
  const currentItems = (cart?.items || []) as LineItem[];

  if (action.type === 'update') {
    return withItems(
      cart,
      currentItems.map((item) => (item.id === action.lineId ? scaleLine(item, action.quantity) : item)),
    );
  }

  if (action.type === 'remove') {
    return withItems(
      cart,
      currentItems.filter((item) => item.id !== action.lineId),
    );
  }

  const { item: newItem, currencyCode } = action;
  if (!newItem) return cart;

  const offerId = newItem.metadata?.offer_id;
  const existing = currentItems.find((item) => item.metadata?.offer_id === offerId);

  const items = existing
    ? currentItems.map((item) =>
        item === existing ? scaleLine(item, (item.quantity || 0) + (newItem.quantity || 0)) : item,
      )
    : [...currentItems, { ...newItem, id: `optimistic:${offerId}` }];

  return withItems(cart, items, currencyCode);
}

export function CartProvider({ children }: PropsWithChildren) {
  const queryClient = useQueryClient();
  const { data } = useQuery(cartQueryOptions());
  const cart = data ?? null;

  const [pendingKeys, setPendingKeys] = useState<string[]>([]);

  const runMutation = useCallback(
    (
      pendingKey: string,
      optimisticAction: OptimisticCartAction,
      mutation: () => Promise<Cart | null>,
    ) =>
      new Promise<void>((resolve, reject) => {
        setPendingKeys((keys) => (keys.includes(pendingKey) ? keys : [...keys, pendingKey]));
        queryClient.setQueryData<Cart | null>(cartQueryKey(), (current) =>
          applyOptimisticAction(current ?? null, optimisticAction),
        );

        mutation()
          .then((nextCart) => {
            queryClient.setQueryData(cartQueryKey(), nextCart);
            resolve();
          })
          .catch(async (error: unknown) => {
            queryClient.setQueryData(
              cartQueryKey(),
              await retrieveCart().catch(() => null),
            );
            reject(error);
          })
          .finally(() => {
            setPendingKeys((keys) => keys.filter((key) => key !== pendingKey));
          });
      }),
    [queryClient],
  );

  const value = useMemo(() => {
    const isAddingItem = pendingKeys.some((key) => key.startsWith('offer:'));
    const isUpdatingItem = pendingKeys.some((key) => !key.startsWith('offer:'));

    return {
      addToCart: ({ offerId, optimisticItem, quantity, countryCode }: AddToCartParams) =>
        runMutation(
          getOfferPendingKey(offerId),
          {
            currencyCode: optimisticItem?.currencyCode || cart?.currency_code || '',
            item: optimisticItem?.item,
            type: 'add',
          },
          () => apiAddToCart({ countryCode, offerId, quantity }),
        ),
      cart,
      isAddingItem,
      isLinePending: (line: { id?: string; metadata?: Record<string, unknown> | null }) => {
        const offerId = line.metadata?.offer_id;
        return (
          (!!line.id && pendingKeys.includes(line.id)) ||
          (typeof offerId === 'string' && pendingKeys.includes(getOfferPendingKey(offerId)))
        );
      },
      isRemovingItem: isUpdatingItem,
      isUpdating: pendingKeys.length > 0,
      isUpdatingItem,
      removeCartItem: (lineId: string) =>
        runMutation(lineId, { lineId, type: 'remove' }, () => apiDeleteLineItem(lineId)),
      updateCartItem: (lineId: string, quantity: number) =>
        runMutation(lineId, { lineId, quantity, type: 'update' }, () =>
          apiUpdateLineItem({ lineId, quantity }),
        ),
    };
  }, [cart, pendingKeys, runMutation]);

  return (
    <CartContext.Provider value={value}>
      <CartDrawerProvider>{children}</CartDrawerProvider>
    </CartContext.Provider>
  );
}
