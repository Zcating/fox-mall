import { describe, expect, it } from 'bun:test';

import { OrderRequestSuccessPage } from '@/features/user';

import { Route } from './orders.$id.request-success';

describe('/$locale/_main/user/orders/$id/request-success route', () => {
  it('mounts OrderRequestSuccessPage', () => {
    expect(Route.options.component).toBe(OrderRequestSuccessPage);
  });
});
