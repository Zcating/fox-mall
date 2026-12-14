import { Suspense } from 'react';

import { Cart } from '@/components/sections/Cart/Cart';

export function CartPage() {
  return (
    <main className="container grid grid-cols-12">
      <Suspense fallback={<>Loading...</>}>
        <Cart />
      </Suspense>
    </main>
  );
}
