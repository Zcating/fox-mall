import { describe, expect, it } from 'bun:test';

import { SellerPage } from '@/features/seller';

import { Route } from './sellers.$handle';

describe('/$locale/_main/sellers/$handle route', () => {
  it('mounts SellerPage', () => {
    expect(Route.options.component).toBe(SellerPage);
  });
});
