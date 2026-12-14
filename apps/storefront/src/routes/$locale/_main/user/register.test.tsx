import { describe, expect, it } from 'bun:test';

import { UserRegisterPage } from '@/features/user';

import { Route } from './register';

describe('/$locale/_main/user/register route', () => {
  it('mounts UserRegisterPage', () => {
    expect(Route.options.component).toBe(UserRegisterPage);
  });
});
