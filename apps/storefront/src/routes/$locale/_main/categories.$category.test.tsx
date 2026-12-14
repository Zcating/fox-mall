import { describe, expect, it } from 'bun:test';

import { CategoryPage } from '@/features/catalog';

import { Route } from './categories.$category';

describe('/$locale/_main/categories/$category route', () => {
  it('mounts CategoryPage', () => {
    expect(Route.options.component).toBe(CategoryPage);
  });
});
