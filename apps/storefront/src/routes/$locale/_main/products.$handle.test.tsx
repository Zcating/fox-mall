import { describe, expect, it } from 'bun:test';

import { ProductPage } from '@/features/catalog';

import { Route } from './products.$handle';

describe('/$locale/_main/products/$handle route', () => {
  it('mounts ProductPage', () => {
    expect(Route.options.component).toBe(ProductPage);
  });
});
