type MetaTag = { title: string } | { name: string; content: string };

const DEFAULT_SITE_NAME = 'fox-mall B2C Demo - Marketplace Storefront';
const STOREFRONT_FALLBACK = 'Storefront';

export const ROBOTS_INDEX = 'index, follow';
export const ROBOTS_NOINDEX = 'noindex, nofollow';

export const getSiteName = () => process.env.NEXT_PUBLIC_SITE_NAME || DEFAULT_SITE_NAME;

export const getSiteDescription = () =>
  process.env.NEXT_PUBLIC_SITE_DESCRIPTION || DEFAULT_SITE_NAME;

const siteNameOr = (fallback: string) => process.env.NEXT_PUBLIC_SITE_NAME || fallback;

type PageHeadInput = {
  title: string;
  description?: string;
  robots?: string;
  meta?: MetaTag[];
};

export const createPageHead = ({
  title,
  description,
  robots,
  meta = [],
}: PageHeadInput): { meta: MetaTag[] } => ({
  meta: [
    { title: `${title} | ${getSiteName()}` },
    ...(description ? [{ name: 'description', content: description }] : []),
    ...(robots ? [{ name: 'robots', content: robots }] : []),
    ...meta,
  ],
});

export const homeHead = () =>
  createPageHead({
    title: 'Home',
    description:
      'Welcome to fox-mall B2C Demo! Create a modern marketplace that you own and customize in every aspect with high-performance, fully customizable storefront.',
    robots: ROBOTS_INDEX,
    meta: [
      {
        name: 'googlebot',
        content: 'index, follow, max-video-preview:-1, max-image-preview:large, max-snippet:-1',
      },
    ],
  });

export const forgotPasswordHead = () =>
  createPageHead({
    title: 'Forgot password',
    description: 'Create a new password',
    robots: ROBOTS_NOINDEX,
  });

export const loginHead = () => createPageHead({ title: 'Login', robots: ROBOTS_NOINDEX });

export const registerHead = () => createPageHead({ title: 'Register', robots: ROBOTS_NOINDEX });

export const resetPasswordHead = () =>
  createPageHead({ title: 'Reset password', robots: ROBOTS_NOINDEX });

export const cartHead = () =>
  createPageHead({
    title: 'Cart',
    description: 'My cart page',
    robots: ROBOTS_NOINDEX,
  });

export const checkoutHead = () =>
  createPageHead({
    title: 'Checkout',
    description: 'My cart page - Checkout',
    robots: ROBOTS_NOINDEX,
  });

export const categoriesHead = () =>
  createPageHead({
    title: 'All Products',
    description: `Browse all products on ${siteNameOr('our store')}`,
    robots: ROBOTS_INDEX,
  });

type EmptyHead = { meta: [] };

const emptyHead = (): EmptyHead => ({ meta: [] });

export const categoryHead = (category?: { name?: string | null } | null) => {
  if (!category?.name) return emptyHead();
  const title = `${category.name} Category`;

  return createPageHead({
    title,
    description: `${title} - ${siteNameOr(STOREFRONT_FALLBACK)}`,
    robots: ROBOTS_INDEX,
  });
};

export const collectionHead = (collection?: { title?: string | null } | null) => {
  if (!collection?.title) return emptyHead();

  return createPageHead({
    title: collection.title,
    description: `${collection.title} - ${siteNameOr(STOREFRONT_FALLBACK)}`,
    robots: ROBOTS_INDEX,
  });
};

export const productHead = (product?: { title?: string | null } | null) => {
  if (!product?.title) return emptyHead();

  return createPageHead({
    title: product.title,
    description: `${product.title} - ${getSiteName()}`,
    robots: ROBOTS_INDEX,
  });
};

export const sellerHead = (seller?: { name?: string | null } | null) => {
  if (!seller?.name) return emptyHead();

  return createPageHead({
    title: seller.name,
    description: `${seller.name} - ${siteNameOr(STOREFRONT_FALLBACK)}`,
    robots: ROBOTS_INDEX,
  });
};

export const orderConfirmedHead = () =>
  createPageHead({
    title: 'Order Confirmed',
    description: 'You purchase was successful',
  });

export const orderGroupConfirmedHead = () =>
  createPageHead({
    title: 'Order Confirmed',
    description: 'Your purchase was successful',
    robots: ROBOTS_NOINDEX,
  });

export const accountHead = () => createPageHead({ title: 'Account' });

export const addressesHead = () => createPageHead({ title: 'Addresses' });

export const messagesHead = () => createPageHead({ title: 'Messages' });

export const ordersHead = () => createPageHead({ title: 'Orders' });

export const orderDetailHead = (orderGroup?: { display_id?: number | null } | null) =>
  orderGroup?.display_id
    ? createPageHead({ title: `Order #${orderGroup.display_id}` })
    : emptyHead();

export const orderReturnHead = () => createPageHead({ title: 'Request Return' });

export const orderReturnSuccessHead = () => createPageHead({ title: 'Return Requested' });

export const userRegisterHead = () => createPageHead({ title: 'Register' });

export const returnsHead = () => createPageHead({ title: 'Returns' });

export const settingsHead = () => createPageHead({ title: 'Settings' });
