import { describe, expect, it } from 'bun:test';

import { MessagesPage } from '@/features/user';

import { Route } from './messages';

describe('/$locale/_main/user/messages route', () => {
  it('mounts MessagesPage', () => {
    expect(Route.options.component).toBe(MessagesPage);
  });
});
