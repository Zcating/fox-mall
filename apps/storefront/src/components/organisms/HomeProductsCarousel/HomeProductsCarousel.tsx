import { useSuspenseQuery } from '@tanstack/react-query';

import { CustomCarousel as Carousel } from '@/components/cells/Carousel/Carousel';
import { productsQueryOptions } from '@/lib/data/products';
import { Product } from '@/types/product';

import { ProductCard } from '../ProductCard/ProductCard';

export const HomeProductsCarousel = ({
  locale,
  sellerProducts,
  home,
}: {
  locale: string;
  sellerProducts: Product[];
  home: boolean;
}) => {
  const { data } = useSuspenseQuery(
    productsQueryOptions({
      countryCode: locale,
      queryParams: {
        limit: home ? 4 : undefined,
        order: 'created_at',
        handle: home ? undefined : sellerProducts.map((product) => product.handle),
      },
    }),
  );

  const products = data.response.products;

  if (!products.length && !sellerProducts.length) return null;

  return (
    <div className="flex justify-center w-full">
      <Carousel
        align="start"
        items={(sellerProducts.length ? sellerProducts : products).map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      />
    </div>
  );
};
