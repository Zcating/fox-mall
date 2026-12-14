import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import type { HttpTypes } from '@medusajs/types';

import type { Product } from '@/types/product';

import { NotFoundView } from '@/components/molecules/NotFoundView/NotFoundView';
import { ProductDetails } from '@/components/organisms/ProductDetails/ProductDetails';
import { ProductGallery } from '@/components/organisms/ProductGallery/ProductGallery';
import { customerQueryOptions } from '@/lib/data/customer';
import { offersQueryOptions } from '@/lib/data/offers';
import { productDetailQueryOptions } from '@/lib/data/products';
import { StoreOffer } from '@/lib/helpers/buybox';

import { HomeProductSection } from '../HomeProductSection/HomeProductSection';

type ProductWithSeller = HttpTypes.StoreProduct & {
  seller?: { store_status?: string; products?: Product[] };
};

export const ProductDetailsPage = ({ handle, locale }: { handle: string; locale: string }) => {
  const { data } = useSuspenseQuery(productDetailQueryOptions(handle, locale));

  const product = data as ProductWithSeller | null;

  if (!product) return null;

  if (product.seller?.store_status === 'SUSPENDED') {
    return <NotFoundView />;
  }

  return <ProductDetailsContent product={product} locale={locale} />;
};

function ProductDetailsContent({
  product,
  locale,
}: {
  product: ProductWithSeller;
  locale: string;
}) {
  const { data: offers } = useSuspenseQuery(offersQueryOptions({ productId: product.id, countryCode: locale }));
  const { data: user } = useQuery(customerQueryOptions());

  return (
    <>
      <div className="flex flex-col md:flex-row lg:gap-12" data-testid="product-details-page">
        <div className="md:w-1/2 md:px-2" data-testid="product-gallery-container">
          <ProductGallery images={product.images || []} />
        </div>
        <div className="md:w-1/2 md:px-2" data-testid="product-details-container">
          <ProductDetails
            product={product}
            locale={locale}
            offers={offers.offers as StoreOffer[]}
            user={user ?? null}
          />
        </div>
      </div>
      <div className="my-8">
        <HomeProductSection
          heading="Similar items"
          products={product.seller?.products}
          locale={locale}
        />
      </div>
    </>
  );
}

export const ProductDetailsPageSkeleton = () => (
  <div
    aria-busy="true"
    className="flex flex-col md:flex-row lg:gap-12"
    data-testid="product-details-page-skeleton"
  >
    <div className="md:w-1/2 md:px-2">
      <div className="aspect-square w-full animate-pulse rounded-sm bg-component-secondary" />
    </div>
    <div className="md:w-1/2 md:px-2">
      <div className="h-64 w-full animate-pulse rounded-sm border bg-component-secondary" />
    </div>
  </div>
);
