import { describe, expect, it } from 'bun:test';

import { CollectionPage } from '@/features/catalog';

import { Route } from './collections.$handle';

describe('/$locale/_main/collections/$handle route', () => {
  it('mounts CollectionPage', () => {
    expect(Route.options.component).toBe(CollectionPage);
  });
});
