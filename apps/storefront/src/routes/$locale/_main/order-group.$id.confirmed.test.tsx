import { describe, expect, it } from 'bun:test';

import { OrderGroupConfirmedPage } from '@/features/cart';

import { Route } from './order-group.$id.confirmed';

describe('/$locale/_main/order-group/$id/confirmed route', () => {
  it('mounts OrderGroupConfirmedPage', () => {
    expect(Route.options.component).toBe(OrderGroupConfirmedPage);
  });
});
