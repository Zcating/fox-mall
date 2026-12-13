import { describe, expect, it } from 'bun:test'

import { LocaleLayout, Route } from './$locale'

describe('$locale layout route', () => {
  it('mounts LocaleLayout', () => {
    expect(Route.options.component).toBe(LocaleLayout)
  })
})
