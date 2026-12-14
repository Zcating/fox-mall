import { createFileRoute } from '@tanstack/react-router';

import { ReturnsPage } from '@/features/user';

export const Route = createFileRoute('/$locale/_main/user/returns')({
  component: ReturnsPage,
});
