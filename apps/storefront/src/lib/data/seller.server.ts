import { SellerDTO } from '@fox-mall/types';
import { sdk } from '../client';

const SELLER_FIELDS =
  'id,name,handle,description,logo,banner,is_premium,metadata,created_at';

export const getSellerByHandleImpl = async (
  handle: string
): Promise<SellerDTO | null> => {

  return (
    sdk.store.sellers.query({
      handle,
      fields: SELLER_FIELDS,
      fetchOptions: { cache: 'no-store' },
    } as never) as unknown as Promise<{ sellers: SellerDTO[] }>
  )
    .then(({ sellers }) => sellers.find((s) => s.handle === handle) ?? null)
    .catch(() => {
      return null;
    });
};
