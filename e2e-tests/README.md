# @fox-mall/e2e-tests

Browser journeys for the three fox-mall surfaces: **admin**, **vendor**, and
**storefront**. Playwright owns the whole stack — no external server has to be
started by hand.

## What it does

On `bun run e2e`, Playwright's `global-setup.ts` boots a full stack:

1. **DB** — a random-named Postgres database (`mercur_e2e_<timestamp>_<rand>`)
   is created from the `DB_*` vars, migrated (`medusa db:migrate`) with core
   migrations + links.
2. **Medusa** — built and started as a child process (`medusa build` +
   `medusa start`) on a random port. `seed-exec.ts` seeds a known admin
   (`admin@medusa.js`), a known approved seller (`seller@medusa.js`), and the
   demo catalog (categories, products, offers, region, publishable key) so the
   storefront has real data.
3. **Admin + Vendor** — each booted programmatically with Vite's JS API
   (`createServer`) on random ports, pointed at the Medusa URL.
4. **Storefront** — the real TanStack Start production server from
   `apps/storefront` (`.output/server/index.mjs`) on a random port, with
   `MEDUSA_BACKEND_URL`, the seeded publishable key and `NEXT_PUBLIC_*` runtime
   env pointed at the same Medusa instance. The stack builds the storefront on
   demand if `.output` is missing.

The live URLs are written to `.stack.json`; journeys read them via
`journeys/fixtures.ts`. `global-teardown.ts` shuts every child process down
(process trees included) and drops the ephemeral DB. Startup failure also
cleans up the DB and any processes already started.

## Local run

From the repo root:

```bash
bun install
bun run build                  # builds @fox-mall/* packages + apps/storefront/.output
docker compose -p fox-mall up -d postgres
cd e2e-tests
bun run e2e:install            # one-time: Playwright chromium
bun run e2e                    # boot stack + run all journeys
```

Other commands:

```bash
bun run e2e:ui                 # interactive Playwright UI
bunx playwright test journeys/storefront-cart.spec.ts   # one spec
bunx tsc --noEmit              # type-check the e2e-tests package
```

Notes:

- `e2e-tests/.env.test` is tracked with the local compose Postgres (`8000`).
  Do not edit it to point elsewhere — override with environment variables
  (`DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`) in the shell or CI.
  `dotenv` does not replace vars that are already set.
- Do not touch the unrelated `5432` / `9200` Postgres instances.
- The repository root must be built before the first run so `@fox-mall/core`,
  `@fox-mall/admin`, `@fox-mall/vendor` and the storefront exist in their built
  form.
- When you are done with the local compose services, stop them with
  `docker compose -p fox-mall down -v`.

## CI

`.github/workflows/e2e.yml` runs on pull requests and pushes to `main`
(path-filtered to the apps, packages, e2e-tests and workflow files).

- One job with **Postgres 16** and **Redis 7** service containers. Their host
  ports match the local convention (`8000` for Postgres, `8001` for Redis), and
  job-level env sets `DB_PORT=8000` / `REDIS_URL=redis://localhost:8001`.
- Bun `1.4.5`, Node 24, cached Bun/store/node_modules/Playwright browsers,
  `bun install --frozen-lockfile`, `bun run build`, then
  `bunx playwright install --with-deps chromium`.
- Runs `cd e2e-tests && bun run e2e`.
- On failure uploads `e2e-tests/playwright-report` (HTML report) and
  `e2e-tests/test-results` (traces, screenshots, videos) as workflow
  artifacts.
- Concurrency group `e2e-${{ github.ref }}` cancels superseded runs, and the
  job has a timeout with headroom for a cold dependency cache.

## Writing new journeys

Follow the existing `admin-login.spec.ts` / `storefront-*.spec.ts` pattern:

- **Pick the fixture**: `createDashboardTest("admin" | "vendor")` binds
  `baseURL` to that panel and injects `loginPage` + `storeSelectPage`;
  `createStorefrontTest()` binds `baseURL` to the storefront and injects the
  `homePage`, `catalogPage`, `productPage`, `cartPage` and `authPage` page
  objects.
- **Page objects live in `journeys/pages/`**: they own locators and actions
  only (navigation, fills, clicks, mutation response waits). They hold no
  assertions; tests own every `expect()`.
- **One test = one behavior**: keep tests small and named after the user-
  visible outcome. Split multi-step flows into separate tests instead of
  asserting several behaviors in one giant test.
- **Web-first assertions only**: use `await expect(locator)...` (`toBeVisible`,
  `toHaveText`, `toHaveURL`, …) with the configured 10s expect timeout. Never
  use `waitForTimeout`/`sleep`; wait on a locator, URL or network response.
- **Selectors**: prefer `getByTestId`, then role/label. Storefront UI exposes
  `data-testid`s such as `header`, `product-card`, `product-title`,
  `product-add-to-cart-button`, `cart-drawer`, `cart-item-title`,
  `cart-item-quantity-value`, `login-page`, `register-page`.
- **Storefront routes are locale-prefixed**: use `STOREFRONT_LOCALE` (`de`)
  from `fixtures.ts` (e.g. `/${STOREFRONT_LOCALE}/categories`). The seeded
  product/category constants live in `journeys/storefront-data.ts`; if you
  seed new data in `seed.ts`, add/update those constants.
- **Cart mutations**: `StorefrontProductPage.addToCart()` and
  `StorefrontCartPage.increaseQuantity()/removeItem()` wait for the TanStack
  Start `/_serverFn/` POST response before assertions/reloads, so optimistic
  UI updates cannot race a refresh.
- **New seed data** belongs in `e2e-tests/seed.ts` (or a helper called from
  it). Keep it deterministic — no reliance on external network or random
  timestamps in runs.
- **Check before pushing**:

  ```bash
  cd e2e-tests && bunx tsc --noEmit
  cd e2e-tests && bun run e2e        # or: bunx playwright test journeys/<new>.spec.ts
  bun run lint
  bun run build
  ```
