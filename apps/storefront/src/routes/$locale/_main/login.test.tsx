import { describe, expect, it } from 'bun:test';

import { LoginPage } from '@/features/auth';

import { Route } from './login';

describe('/$locale/_main/login route', () => {
  it('mounts LoginPage', () => {
    expect(Route.options.component).toBe(LoginPage);
  });
});
