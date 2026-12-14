import { describe, expect, it } from 'bun:test';

import { MainLayout } from '@/features/shell';

import { Route } from './_main';

describe('/$locale/_main route', () => {
  it('mounts MainLayout', () => {
    expect(Route.options.component).toBe(MainLayout);
  });
});
