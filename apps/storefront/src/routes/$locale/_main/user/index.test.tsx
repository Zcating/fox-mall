import { describe, expect, it } from 'bun:test';

import { UserPage } from '@/features/user';

import { Route } from './index';

describe('/$locale/_main/user/ route', () => {
  it('mounts UserPage', () => {
    expect(Route.options.component).toBe(UserPage);
  });
});
