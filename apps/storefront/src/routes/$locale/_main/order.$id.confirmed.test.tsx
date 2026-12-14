import { describe, expect, it } from 'bun:test';

import { OrderConfirmedPage } from '@/features/cart';

import { Route } from './order.$id.confirmed';

describe('/$locale/_main/order/$id/confirmed route', () => {
  it('mounts OrderConfirmedPage', () => {
    expect(Route.options.component).toBe(OrderConfirmedPage);
  });
});
