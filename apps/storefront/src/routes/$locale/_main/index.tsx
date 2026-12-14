import { createFileRoute } from '@tanstack/react-router';

import { HomePage } from '@/features/home';
import { homeHead } from '@/features/shell';

export const Route = createFileRoute('/$locale/_main/')({
  head: homeHead,
  component: HomePage,
});
