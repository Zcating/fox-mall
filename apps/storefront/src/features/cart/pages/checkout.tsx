import { useSuspenseQuery } from '@tanstack/react-query';
import { Suspense } from 'react';

import { NotFoundView } from '@/components/molecules/NotFoundView/NotFoundView';
import PaymentWrapper from '@/components/organisms/PaymentContainer/PaymentWrapper';
import { CheckoutHeader } from '@/components/sections/CheckoutHeader/CheckoutHeader';
import { CartAddressSection } from '@/components/sections/CartAddressSection/CartAddressSection';
import CartPaymentSection from '@/components/sections/CartPaymentSection/CartPaymentSection';
import CartReview from '@/components/sections/CartReview/CartReview';
import CartShippingMethodsSection from '@/components/sections/CartShippingMethodsSection/CartShippingMethodsSection';
import { cartQueryOptions, retrieveCart } from '@/lib/data/cart';
import { customerQueryOptions, retrieveCustomer } from '@/lib/data/customer';
import { shippingMethodsQueryOptions } from '@/lib/data/fulfillment';
import { paymentMethodsQueryOptions } from '@/lib/data/payment';
import type { StoreCardShippingMethod } from '@/components/sections/CartShippingMethodsSection/CartShippingMethodsSection';

type Cart = NonNullable<Awaited<ReturnType<typeof retrieveCart>>>;
type Customer = Awaited<ReturnType<typeof retrieveCustomer>>;

export function CheckoutPage() {
  return (
    <>
      <CheckoutHeader />
      <Suspense
        fallback={
          <div
            className="container flex items-center justify-center"
            data-testid="checkout-page-loading"
          >
            Loading...
          </div>
        }
      >
        <CheckoutContent />
      </Suspense>
    </>
  );
}

function CheckoutContent() {
  const { data: cart } = useSuspenseQuery(cartQueryOptions());
  const { data: customer } = useSuspenseQuery(customerQueryOptions());

  if (!cart) {
    return <NotFoundView />;
  }

  return <CheckoutBody cart={cart} customer={customer ?? null} />;
}

function CheckoutBody({ cart, customer }: { cart: Cart; customer: Customer }) {
  const { data: shippingMethods } = useSuspenseQuery(shippingMethodsQueryOptions(cart.id, false));
  const { data: paymentMethods } = useSuspenseQuery(
    paymentMethodsQueryOptions(cart.region?.id ?? ''),
  );

  return (
    <PaymentWrapper cart={cart}>
      <main className="container" data-testid="checkout-page">
        <div className="grid gap-8 lg:grid-cols-11">
          <div className="flex flex-col gap-4 lg:col-span-6" data-testid="checkout-steps-container">
            <CartAddressSection cart={cart} customer={customer} />
            <CartShippingMethodsSection
              cart={cart}
              availableShippingMethods={(shippingMethods ?? []) as StoreCardShippingMethod[]}
            />
            <CartPaymentSection cart={cart} availablePaymentMethods={paymentMethods} />
          </div>

          <div className="lg:col-span-5" data-testid="checkout-review-container">
            <CartReview cart={cart} />
          </div>
        </div>
      </main>
    </PaymentWrapper>
  );
}
