import { describe, expect, it } from 'bun:test'

import { CatalogIndexPage } from '@/features/catalog'

import { Route } from './index'

describe('$locale/index route', () => {
  it('mounts CatalogIndexPage', () => {
    expect(Route.options.component).toBe(CatalogIndexPage)
  })
})
