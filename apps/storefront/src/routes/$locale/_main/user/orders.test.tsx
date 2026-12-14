import { describe, expect, it } from 'bun:test';

import { OrdersPage } from '@/features/user';

import { Route } from './orders';

describe('/$locale/_main/user/orders route', () => {
  it('mounts OrdersPage', () => {
    expect(Route.options.component).toBe(OrdersPage);
  });
});
