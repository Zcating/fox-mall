
FROM node:24-slim AS bun-base
RUN npm install -g bun@1.4.5 --no-audit --no-fund

FROM bun-base AS deps
WORKDIR /app
ENV MERCUR_DISABLE_TELEMETRY=true DO_NOT_TRACK=1
COPY package.json bun.lock turbo.json .npmrc ./
COPY packages ./packages
COPY apps ./apps
COPY integration-tests ./integration-tests
COPY e2e-tests ./e2e-tests
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile

FROM deps AS packages
RUN bunx turbo run build --filter=@fox-mall/core... --filter=@fox-mall/admin... --filter=@fox-mall/vendor... --filter=@fox-mall/stripe-connector-plugin...

FROM packages AS api-builder
ENV NODE_ENV=production \
    DATABASE_URL=postgres://postgres:postgres@postgres:5432/medusa-v2 \
    REDIS_URL=redis://redis:6379 \
    JWT_SECRET=supersecret \
    COOKIE_SECRET=supersecret \
    STORE_CORS=http://localhost:8013,http://localhost:8011,http://localhost:8012,http://localhost:8010 \
    ADMIN_CORS=http://localhost:8011,http://localhost:8010 \
    VENDOR_CORS=http://localhost:8012,http://localhost:8010 \
    AUTH_CORS=http://localhost:8011,http://localhost:8012,http://localhost:8010,http://localhost:8013 \
    MERCUR_VENDOR_URL=http://localhost:8012 \
    VENDOR_URL=http://localhost:8012 \
    BACKEND_URL=http://localhost:8010 \
    FILE_BACKEND_URL=http://localhost:8010/static
RUN cd apps/api && { bun x medusa build || test -f .medusa/server/medusa-config.js; }

FROM node:24-slim AS api
ENV NODE_ENV=production PORT=8010
WORKDIR /app
COPY --from=api-builder /usr/local/lib/node_modules/bun /usr/local/lib/node_modules/bun
COPY --from=api-builder /app /app
COPY --chmod=755 docker/api-entrypoint.sh /usr/local/bin/api-entrypoint.sh
COPY --chmod=755 docker/db-state.mjs /usr/local/bin/db-state.mjs
RUN sed -i 's/\r$//' /usr/local/bin/api-entrypoint.sh /usr/local/bin/db-state.mjs \
    && ln -sf ../lib/node_modules/bun/bin/bun.exe /usr/local/bin/bun \
    && mkdir -p /app/apps/api/static
EXPOSE 8010
ENTRYPOINT ["/usr/local/bin/api-entrypoint.sh"]

FROM packages AS admin-builder
ARG VITE_MERCUR_BACKEND_URL=http://localhost:8010
ARG VITE_MERCUR_VENDOR_URL=http://localhost:8012
ENV NODE_ENV=production \
    VITE_MERCUR_BACKEND_URL=$VITE_MERCUR_BACKEND_URL \
    VITE_MERCUR_VENDOR_URL=$VITE_MERCUR_VENDOR_URL
RUN cd apps/admin && bun x vite build

FROM nginx:1.27-alpine AS admin
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=admin-builder /app/apps/admin/dist /usr/share/nginx/html
EXPOSE 80

FROM packages AS vendor-builder
ARG VITE_MERCUR_BACKEND_URL=http://localhost:8010
ENV NODE_ENV=production VITE_MERCUR_BACKEND_URL=$VITE_MERCUR_BACKEND_URL
RUN cd apps/vendor && bun x vite build

FROM nginx:1.27-alpine AS vendor
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=vendor-builder /app/apps/vendor/dist /usr/share/nginx/html
EXPOSE 80

FROM packages AS storefront-builder
ARG MEDUSA_BACKEND_URL=http://localhost:8010
ARG NEXT_PUBLIC_MEDUSA_BACKEND_URL=http://localhost:8010
ARG NEXT_PUBLIC_BASE_URL=http://localhost:8013
ARG NEXT_PUBLIC_VENDOR_URL=http://localhost:8012
ARG NEXT_PUBLIC_DEFAULT_REGION=de
ENV NODE_ENV=production \
    MEDUSA_BACKEND_URL=$MEDUSA_BACKEND_URL \
    NEXT_PUBLIC_MEDUSA_BACKEND_URL=$NEXT_PUBLIC_MEDUSA_BACKEND_URL \
    NEXT_PUBLIC_BASE_URL=$NEXT_PUBLIC_BASE_URL \
    NEXT_PUBLIC_VENDOR_URL=$NEXT_PUBLIC_VENDOR_URL \
    NEXT_PUBLIC_DEFAULT_REGION=$NEXT_PUBLIC_DEFAULT_REGION \
    NEXT_PUBLIC_STRIPE_KEY=supersecret \
    REVALIDATE_SECRET=supersecret
RUN cd apps/storefront && bun run build

FROM node:24-slim AS storefront
ENV NODE_ENV=production PORT=8013 HOST=0.0.0.0
WORKDIR /app/apps/storefront
COPY --from=storefront-builder /usr/local/lib/node_modules/bun /usr/local/lib/node_modules/bun
COPY --from=storefront-builder /app/apps/storefront/.output ./.output
COPY --chmod=755 docker/storefront-entrypoint.sh /usr/local/bin/storefront-entrypoint.sh
COPY --chmod=755 docker/db-state.mjs /usr/local/bin/db-state.mjs
RUN sed -i 's/\r$//' /usr/local/bin/storefront-entrypoint.sh /usr/local/bin/db-state.mjs \
    && ln -sf ../lib/node_modules/bun/bin/bun.exe /usr/local/bin/bun
EXPOSE 8013
ENTRYPOINT ["/usr/local/bin/storefront-entrypoint.sh"]
