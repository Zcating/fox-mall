import { describe, expect, it } from 'bun:test';

import { UserLayout } from '@/features/shell';

import { Route } from './user';

describe('/$locale/_main/user route', () => {
  it('mounts UserLayout', () => {
    expect(Route.options.component).toBe(UserLayout);
  });
});
