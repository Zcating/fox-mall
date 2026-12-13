import { describe, expect, it } from 'bun:test'

import { SdkProbePage } from '@/features/spike'

import { Route } from './sdk-probe'

describe('sdk-probe route', () => {
  it('mounts SdkProbePage', () => {
    expect(Route.options.component).toBe(SdkProbePage)
  })
})
