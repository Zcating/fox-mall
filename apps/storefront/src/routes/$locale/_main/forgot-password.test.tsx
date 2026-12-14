import { describe, expect, it } from 'bun:test';

import { ForgotPasswordPage } from '@/features/auth';

import { Route } from './forgot-password';

describe('/$locale/_main/forgot-password route', () => {
  it('mounts ForgotPasswordPage', () => {
    expect(Route.options.component).toBe(ForgotPasswordPage);
  });
});
