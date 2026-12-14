import { describe, expect, it } from 'bun:test';

import { CheckoutPage } from '@/features/cart';

import { Route } from './checkout';

describe('/$locale/checkout route', () => {
  it('mounts CheckoutPage', () => {
    expect(Route.options.component).toBe(CheckoutPage);
  });
});
