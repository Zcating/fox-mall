import { describe, expect, it } from 'bun:test';

import { OrderDetailPage } from '@/features/user';

import { Route } from './orders.$id.index';

describe('/$locale/_main/user/orders/$id route', () => {
  it('mounts OrderDetailPage', () => {
    expect(Route.options.component).toBe(OrderDetailPage);
  });
});
