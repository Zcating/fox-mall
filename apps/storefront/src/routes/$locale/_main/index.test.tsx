import { describe, expect, it } from 'bun:test';

import { HomePage } from '@/features/home';

import { Route } from './index';

describe('/$locale/_main/ route', () => {
  it('mounts HomePage', () => {
    expect(Route.options.component).toBe(HomePage);
  });
});
