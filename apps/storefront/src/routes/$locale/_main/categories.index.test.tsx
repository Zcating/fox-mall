import { describe, expect, it } from 'bun:test';

import { CategoriesPage } from '@/features/catalog';

import { Route } from './categories.index';

describe('/$locale/_main/categories route', () => {
  it('mounts CategoriesPage', () => {
    expect(Route.options.component).toBe(CategoriesPage);
  });
});
