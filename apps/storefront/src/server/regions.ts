import { createServerFn } from '@tanstack/react-start'

import { sdk } from './sdk.server'

export type StoreRegion = {
  id: string
  name: string
  countries: { iso_2: string; display_name?: string }[]
}

export const listRegions = createServerFn({ method: 'GET' }).handler(
  async (): Promise<StoreRegion[]> => {
    const response = (await sdk.store.regions.query({
      fields: 'id,name,*countries',
      fetchOptions: { cache: 'no-store' },
    })) as unknown as { regions: StoreRegion[] }

    return response.regions
  },
)

export function countryCodesOf(regions: StoreRegion[]) {
  return [...new Set(regions.flatMap((region) => region.countries.map((country) => country.iso_2)))].sort()
}
