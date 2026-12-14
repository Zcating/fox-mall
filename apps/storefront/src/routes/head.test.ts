import { afterAll, beforeAll, describe, expect, it } from 'bun:test';

import { Route as forgotPasswordRoute } from './$locale/_main/forgot-password';
import { Route as loginRoute } from './$locale/_main/login';
import { Route as registerRoute } from './$locale/_main/register';
import { Route as checkoutRoute } from './$locale/checkout';
import { Route as cartRoute } from './$locale/_main/cart';
import { Route as categoryRoute } from './$locale/_main/categories.$category';
import { Route as categoriesRoute } from './$locale/_main/categories.index';
import { Route as collectionRoute } from './$locale/_main/collections.$handle';
import { Route as orderGroupConfirmedRoute } from './$locale/_main/order-group.$id.confirmed';
import { Route as orderConfirmedRoute } from './$locale/_main/order.$id.confirmed';
import { Route as homeRoute } from './$locale/_main/index';
import { Route as productRoute } from './$locale/_main/products.$handle';
import { Route as sellerRoute } from './$locale/_main/sellers.$handle';
import { Route as resetPasswordRoute } from './$locale/_main/reset-password';
import { Route as addressesRoute } from './$locale/_main/user/addresses';
import { Route as messagesRoute } from './$locale/_main/user/messages';
import { Route as orderDetailRoute } from './$locale/_main/user/orders.$id.index';
import { Route as orderReturnSuccessRoute } from './$locale/_main/user/orders.$id.request-success';
import { Route as orderReturnRoute } from './$locale/_main/user/orders.$id.return';
import { Route as ordersRoute } from './$locale/_main/user/orders.index';
import { Route as accountRoute } from './$locale/_main/user/index';
import { Route as userRegisterRoute } from './$locale/_main/user/register';
import { Route as returnsRoute } from './$locale/_main/user/returns';
import { Route as settingsRoute } from './$locale/_main/user/settings';

type Meta = Array<Record<string, unknown>>;
type HeadFn = (ctx: {
  loaderData?: unknown;
  params: Record<string, string>;
}) => { meta?: Meta } | Promise<{ meta?: Meta }>;

const runHead = async (route: { options: { head?: unknown } }, loaderData?: unknown) => {
  const head = route.options.head as HeadFn | undefined;
  expect(head).toBeDefined();
  const result = await head!({ loaderData, params: {} });
  return result.meta ?? [];
};

const titleOf = (meta: Meta) => meta.find((entry) => typeof entry.title === 'string')?.title;
const contentOf = (meta: Meta, name: string) =>
  meta.find((entry) => entry.name === name)?.content;

let previousSiteName: string | undefined;

beforeAll(() => {
  previousSiteName = process.env.NEXT_PUBLIC_SITE_NAME;
  process.env.NEXT_PUBLIC_SITE_NAME = 'Parity Test Store';
});

afterAll(() => {
  if (previousSiteName === undefined) delete process.env.NEXT_PUBLIC_SITE_NAME;
  else process.env.NEXT_PUBLIC_SITE_NAME = previousSiteName;
});

const cases: Array<{
  name: string;
  route: { options: { head?: unknown } };
  loaderData?: unknown;
  title: string;
  description?: string;
  robots?: string;
}> = [
  {
    name: 'home',
    route: homeRoute,
    title: 'Home | Parity Test Store',
    description:
      'Welcome to fox-mall B2C Demo! Create a modern marketplace that you own and customize in every aspect with high-performance, fully customizable storefront.',
    robots: 'index, follow',
  },
  {
    name: 'forgot-password',
    route: forgotPasswordRoute,
    title: 'Forgot password | Parity Test Store',
    description: 'Create a new password',
    robots: 'noindex, nofollow',
  },
  {
    name: 'login',
    route: loginRoute,
    title: 'Login | Parity Test Store',
    robots: 'noindex, nofollow',
  },
  {
    name: 'register',
    route: registerRoute,
    title: 'Register | Parity Test Store',
    robots: 'noindex, nofollow',
  },
  {
    name: 'reset-password',
    route: resetPasswordRoute,
    title: 'Reset password | Parity Test Store',
    robots: 'noindex, nofollow',
  },
  {
    name: 'cart',
    route: cartRoute,
    title: 'Cart | Parity Test Store',
    description: 'My cart page',
    robots: 'noindex, nofollow',
  },
  {
    name: 'checkout',
    route: checkoutRoute,
    title: 'Checkout | Parity Test Store',
    description: 'My cart page - Checkout',
    robots: 'noindex, nofollow',
  },
  {
    name: 'categories',
    route: categoriesRoute,
    title: 'All Products | Parity Test Store',
    description: 'Browse all products on Parity Test Store',
    robots: 'index, follow',
  },
  {
    name: 'category',
    route: categoryRoute,
    loaderData: { name: 'Sandals' },
    title: 'Sandals Category | Parity Test Store',
    description: 'Sandals Category - Parity Test Store',
    robots: 'index, follow',
  },
  {
    name: 'collection',
    route: collectionRoute,
    loaderData: { title: 'Summer Edit' },
    title: 'Summer Edit | Parity Test Store',
    description: 'Summer Edit - Parity Test Store',
    robots: 'index, follow',
  },
  {
    name: 'product',
    route: productRoute,
    loaderData: { title: 'Cloudpeak Starlet Sandal' },
    title: 'Cloudpeak Starlet Sandal | Parity Test Store',
    description: 'Cloudpeak Starlet Sandal - Parity Test Store',
    robots: 'index, follow',
  },
  {
    name: 'seller',
    route: sellerRoute,
    loaderData: { name: 'Sole Society' },
    title: 'Sole Society | Parity Test Store',
    description: 'Sole Society - Parity Test Store',
    robots: 'index, follow',
  },
  {
    name: 'order-confirmed',
    route: orderConfirmedRoute,
    title: 'Order Confirmed | Parity Test Store',
    description: 'You purchase was successful',
  },
  {
    name: 'order-group-confirmed',
    route: orderGroupConfirmedRoute,
    title: 'Order Confirmed | Parity Test Store',
    description: 'Your purchase was successful',
    robots: 'noindex, nofollow',
  },
  {
    name: 'account',
    route: accountRoute,
    title: 'Account | Parity Test Store',
  },
  {
    name: 'addresses',
    route: addressesRoute,
    title: 'Addresses | Parity Test Store',
  },
  {
    name: 'messages',
    route: messagesRoute,
    title: 'Messages | Parity Test Store',
  },
  {
    name: 'orders',
    route: ordersRoute,
    title: 'Orders | Parity Test Store',
  },
  {
    name: 'order-detail',
    route: orderDetailRoute,
    loaderData: { display_id: 42 },
    title: 'Order #42 | Parity Test Store',
  },
  {
    name: 'order-return',
    route: orderReturnRoute,
    title: 'Request Return | Parity Test Store',
  },
  {
    name: 'order-return-success',
    route: orderReturnSuccessRoute,
    title: 'Return Requested | Parity Test Store',
  },
  {
    name: 'user-register',
    route: userRegisterRoute,
    title: 'Register | Parity Test Store',
  },
  {
    name: 'returns',
    route: returnsRoute,
    title: 'Returns | Parity Test Store',
  },
  {
    name: 'settings',
    route: settingsRoute,
    title: 'Settings | Parity Test Store',
  },
];

describe('storefront route head metadata', () => {
  for (const testCase of cases) {
    it(`${testCase.name} exposes title, description and robots`, async () => {
      const meta = await runHead(testCase.route, testCase.loaderData);

      expect(titleOf(meta)).toBe(testCase.title);
      if (testCase.description) {
        expect(contentOf(meta, 'description')).toBe(testCase.description);
      } else {
        expect(contentOf(meta, 'description')).toBeUndefined();
      }
      expect(contentOf(meta, 'robots')).toBe(testCase.robots);
    });
  }

  it('home includes the googlebot robots directive', async () => {
    const meta = await runHead(homeRoute);
    expect(contentOf(meta, 'googlebot')).toBe(
      'index, follow, max-video-preview:-1, max-image-preview:large, max-snippet:-1',
    );
  });
});
