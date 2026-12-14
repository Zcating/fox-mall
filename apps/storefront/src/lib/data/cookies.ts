import { getCookie, setCookie } from '@tanstack/react-start/server';

export const getAuthHeaders = async (): Promise<
  { authorization: string } | Record<string, never>
> => {
  const token = getCookie('_medusa_jwt');

  if (!token) {
    return {};
  }

  return { authorization: `Bearer ${token}` };
};

export const getCacheTag = async (tag: string): Promise<string> => {
  const cacheId = getCookie('_medusa_cache_id');

  if (!cacheId) {
    return '';
  }

  return `${tag}-${cacheId}`;
};

export const getCacheOptions = async (
  tag: string
): Promise<{ tags: string[] } | Record<string, never>> => {
  const cacheTag = await getCacheTag(tag);

  if (!cacheTag) {
    return {};
  }

  return { tags: [cacheTag] };
};

export const setAuthToken = async (token: string) => {
  setCookie('_medusa_jwt', token, {
    maxAge: 60 * 60 * 24 * 7,
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  });
};

export const removeAuthToken = async () => {
  setCookie('_medusa_jwt', '', { maxAge: 0, path: '/' });
};

export const getCartId = async () => getCookie('_medusa_cart_id');

export const setCartId = async (cartId: string) => {
  setCookie('_medusa_cart_id', cartId, {
    maxAge: 60 * 60 * 24 * 7,
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  });
};

export const removeCartId = async () => {
  setCookie('_medusa_cart_id', '', { maxAge: 0, path: '/' });
};
