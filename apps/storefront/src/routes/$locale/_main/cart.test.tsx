import { describe, expect, it } from 'bun:test';

import { CartPage } from '@/features/cart';

import { Route } from './cart';

describe('/$locale/_main/cart route', () => {
  it('mounts CartPage', () => {
    expect(Route.options.component).toBe(CartPage);
  });
});
