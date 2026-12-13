import { describe, expect, it } from 'bun:test'

import { ProductDetailPage } from '@/features/catalog'

import { Route } from './products.$handle'

describe('$locale/products/$handle route', () => {
  it('mounts ProductDetailPage', () => {
    expect(Route.options.component).toBe(ProductDetailPage)
  })
})
