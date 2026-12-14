import { describe, expect, it } from 'bun:test';

import { ReturnsPage } from '@/features/user';

import { Route } from './returns';

describe('/$locale/_main/user/returns route', () => {
  it('mounts ReturnsPage', () => {
    expect(Route.options.component).toBe(ReturnsPage);
  });
});
