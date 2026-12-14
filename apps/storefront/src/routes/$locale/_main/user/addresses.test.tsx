import { describe, expect, it } from 'bun:test';

import { AddressesPage } from '@/features/user';

import { Route } from './addresses';

describe('/$locale/_main/user/addresses route', () => {
  it('mounts AddressesPage', () => {
    expect(Route.options.component).toBe(AddressesPage);
  });
});
