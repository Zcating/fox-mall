import { createContext, useContext } from 'react';

import { Cart, StoreCartLineItemOptimisticUpdate } from '@/types/cart';

export interface AddToCartParams {
  countryCode: string;
  offerId: string;
  optimisticItem?: { currencyCode: string; item: StoreCartLineItemOptimisticUpdate };
  quantity: number;
}

export interface CartContextValue {
  addToCart: (params: AddToCartParams) => Promise<void>;
  cart: Cart | null;
  isAddingItem: boolean;
  isLinePending: (line: { id?: string; metadata?: Record<string, unknown> | null }) => boolean;
  isRemovingItem: boolean;
  isUpdating: boolean;
  isUpdatingItem: boolean;
  removeCartItem: (lineId: string) => Promise<void>;
  updateCartItem: (lineId: string, quantity: number) => Promise<void>;
}

export const CartContext = createContext<CartContextValue | null>(null);

export const getOfferPendingKey = (offerId: string) => `offer:${offerId}`;

export function useCartContext() {
  const context = useContext(CartContext);

  if (!context) {
    throw new Error('useCartContext must be used within a CartProvider');
  }

  return context;
}
