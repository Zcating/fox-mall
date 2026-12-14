import { describe, expect, it } from 'bun:test';

import { OrderReturnPage } from '@/features/user';

import { Route } from './orders.$id.return';

describe('/$locale/_main/user/orders/$id/return route', () => {
  it('mounts OrderReturnPage', () => {
    expect(Route.options.component).toBe(OrderReturnPage);
  });
});
