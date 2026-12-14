import { createFileRoute } from '@tanstack/react-router';

import { SettingsPage } from '@/features/user';

export const Route = createFileRoute('/$locale/_main/user/settings')({
  component: SettingsPage,
});
