import { describe, expect, it } from 'bun:test';

import { OrdersPage } from '@/features/user';

import { Route } from './orders.index';

describe('/$locale/_main/user/orders route', () => {
  it('mounts OrdersPage', () => {
    expect(Route.options.component).toBe(OrdersPage);
  });

  it('redirects guests to the localized login route', async () => {
    const beforeLoad = Route.options.beforeLoad as unknown as (options: {
      context: { queryClient: { ensureQueryData: () => Promise<null> } };
      params: { locale: string };
    }) => Promise<unknown>;
    const redirect = await beforeLoad({
      context: { queryClient: { ensureQueryData: async () => null } },
      params: { locale: 'de' },
    }).catch((error) => error);

    expect((redirect as { options?: { to?: string } }).options?.to).toBe('/$locale/login');
  });
});
