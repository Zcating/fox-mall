import { useSuspenseQuery } from '@tanstack/react-query';
import { Suspense } from 'react';

import { RouteFallback } from '@/components/molecules/RouteFallback/RouteFallback';
import { UserNavigation } from '@/components/molecules/UserNavigation/UserNavigation';
import { customerQueryOptions } from '@/lib/data/customer';

export function UserPage() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <UserContent />
    </Suspense>
  );
}

function UserContent() {
  const { data: user } = useSuspenseQuery(customerQueryOptions());

  return (
    <main className="container">
      <div className="grid grid-cols-1 md:grid-cols-4 mt-6 gap-5 md:gap-8">
        <UserNavigation />
        <div className="md:col-span-3">
          <h1 className="heading-xl uppercase">Welcome {user?.first_name}</h1>
          <p className="label-md">Your account is ready to go!</p>
        </div>
      </div>
    </main>
  );
}
