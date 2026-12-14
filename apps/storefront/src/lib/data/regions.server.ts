import { HttpTypes } from '@medusajs/types';
import medusaError from '@/lib/helpers/medusa-error';
import { sdk } from '../client';

export const listRegionsImpl = async (): Promise<HttpTypes.StoreRegion[]> => {

  return sdk.store.regions
    .query({ fetchOptions: { cache: 'no-store' } })
    .then(({ regions }) => regions)
    .catch(() => {
      return [] as HttpTypes.StoreRegion[];
    });
};

export const retrieveRegionImpl = async (id: string) => {

  return sdk.store.regions.$id
    .query({ $id: id, fetchOptions: { cache: 'no-store' } })
    .then(({ region }) => region)
    .catch(medusaError);
};

export const getRegionImpl = async (countryCode: string) => {
  try {
    const regions = await listRegionsImpl();

    const regionMap = new Map<string, HttpTypes.StoreRegion>();
    regions.forEach(region => {
      region.countries?.forEach(c => {
        regionMap.set(c?.iso_2 ?? '', region);
      });
    });

    return regionMap.get(countryCode) ?? regionMap.get('us');
  } catch (e) {
    return null;
  }
};

export const listCountryCodesImpl = async (): Promise<string[]> => {
  const regions = await listRegionsImpl().catch(() => [] as HttpTypes.StoreRegion[]);
  return regions.flatMap(region =>
    (region.countries ?? []).map(country => country.iso_2).filter((code): code is string => !!code)
  );
};
