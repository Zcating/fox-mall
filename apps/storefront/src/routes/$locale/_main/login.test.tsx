import { describe, expect, it } from 'bun:test';

import { LoginPage } from '@/features/auth';

import { Route } from './login';

describe('/$locale/_main/login route', () => {
  it('mounts LoginPage', () => {
    expect(Route.options.component).toBe(LoginPage);
  });

  it('redirects authenticated visitors to the localized account route', async () => {
    const beforeLoad = Route.options.beforeLoad as unknown as (options: {
      context: { queryClient: { ensureQueryData: () => Promise<{ id: string }> } };
      params: { locale: string };
    }) => Promise<unknown>;
    const redirect = await beforeLoad({
      context: { queryClient: { ensureQueryData: async () => ({ id: 'cus_1' }) } },
      params: { locale: 'de' },
    }).catch((error) => error);

    expect((redirect as { options?: { to?: string } }).options?.to).toBe('/$locale/user');
  });
});
