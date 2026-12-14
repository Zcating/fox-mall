import { createFileRoute } from '@tanstack/react-router';

import { UserLayout } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/user')({
  component: UserLayout,
});
