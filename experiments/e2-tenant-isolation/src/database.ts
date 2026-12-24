import { execFileSync, spawnSync } from "node:child_process"
import { performance } from "node:perf_hooks"
import { Client, Pool, types } from "pg"
import {
  CUSTOMERS_PER_TENANT,
  ORDERS_PER_TENANT,
  TENANT_A,
  TENANT_B
} from "./domain.ts"

types.setTypeParser(20, (value: string) => Number(value))

export const POSTGRES_IMAGE = "postgres:16.13-alpine"
export const APP_ROLE = "app_user"
export const APP_PASSWORD = "app_user_pw"
export const CONTAINER_LABEL = "fox-mall.e2.tenant-isolation=1"
export const DB_RLS = "e2_rls"
export const DB_APP = "e2_app"

export type ContainerInfo = {
  name: string
  image: string
  host: string
  port: number
  label: string
  imageId: string
  postgresVersion: string
}

export type CleanupResult = {
  containerName: string
  removed: boolean
  remaining: string
  error: string | null
}

export type SeedTimings = {
  schemaMs: number
  seedCustomersMs: number
  seedOrdersMs: number
  constraintsAndIndexesMs: number
  analyzeMs: number
  grantsMs: number
  rlsMs: number
  totalSqlMs: number
}

export type TenantBaseline = {
  tenantId: string
  orderCount: number
  orderAmountSum: number
  customerCount: number
}

export type BaselineSummary = {
  tenants: ReadonlyArray<TenantBaseline>
  totalOrders: number
  totalAmount: number
  totalCustomers: number
}

export type RoleVerification = {
  database: string
  currentUser: string
  isSuperuser: boolean
  bypassRls: boolean
  ordersOwner: string
  ordersRlsEnabled: boolean
  ordersRlsForced: boolean
  customersRlsEnabled: boolean
  customersRlsForced: boolean
  ordersPolicies: ReadonlyArray<string>
  customersPolicies: ReadonlyArray<string>
}

export type SeedOptions = {
  database: string
  enableRls: boolean
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

export const adminConnectionUrl = (port: number, database: string): string =>
  `postgres://postgres:postgres@127.0.0.1:${port}/${database}`

export const appConnectionUrl = (port: number, database: string): string =>
  `postgres://${APP_ROLE}:${APP_PASSWORD}@127.0.0.1:${port}/${database}`

export const startPostgresContainer = async (): Promise<{
  container: ContainerInfo
  startupMs: number
}> => {
  const startedAt = performance.now()
  const name = `fox-mall-e2-tenant-${Date.now().toString(36)}-${process.pid}`
  const imageId = execFileSync("docker", ["image", "inspect", POSTGRES_IMAGE, "--format", "{{.Id}}"], {
    encoding: "utf8"
  }).trim()
  const runArgs = [
    "run",
    "-d",
    "--name",
    name,
    "--label",
    CONTAINER_LABEL,
    "-e",
    "POSTGRES_PASSWORD=postgres",
    "-e",
    "POSTGRES_USER=postgres",
    "-e",
    "POSTGRES_DB=postgres",
    "-p",
    "127.0.0.1::5432",
    POSTGRES_IMAGE,
    "-c",
    "max_connections=200"
  ]
  const containerId = execFileSync("docker", runArgs, { encoding: "utf8" }).trim()
  if (containerId.length === 0) {
    throw new Error("docker run did not return a container id")
  }
  const portOutput = execFileSync("docker", ["port", name, "5432/tcp"], {
    encoding: "utf8"
  }).trim()
  const firstPortLine = portOutput.split(/\r?\n/)[0] ?? ""
  const portText = firstPortLine.slice(firstPortLine.lastIndexOf(":") + 1)
  const port = Number(portText)
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`could not parse mapped port from docker port output: ${portOutput}`)
  }
  let lastError: unknown = new Error("postgres not ready")
  let postgresVersion = ""
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    const client = new Client({
      connectionString: adminConnectionUrl(port, "postgres"),
      connectionTimeoutMillis: 2000
    })
    try {
      await client.connect()
      const result = await client.query<{ version: string }>("SELECT version() AS version")
      postgresVersion = result.rows[0]?.version ?? ""
      await client.end()
      const startupMs = performance.now() - startedAt
      return {
        container: {
          name,
          image: POSTGRES_IMAGE,
          host: "127.0.0.1",
          port,
          label: CONTAINER_LABEL,
          imageId,
          postgresVersion
        },
        startupMs
      }
    } catch (error) {
      lastError = error
      try {
        await client.end()
      } catch (endError) {
        void endError
      }
      await sleep(250)
    }
  }
  throw new Error(`postgres container did not become ready in 60s: ${String(lastError)}`)
}

export const removeContainer = (name: string): CleanupResult => {
  let errorText: string | null = null
  const removeResult = spawnSync("docker", ["rm", "-f", name], { encoding: "utf8" })
  if (removeResult.status !== 0) {
    errorText = `${removeResult.stderr ?? ""}${removeResult.stdout ?? ""}`.trim()
  }
  const check = spawnSync(
    "docker",
    ["ps", "-a", "--filter", `name=^/${name}$`, "--format", "{{.Names}}"],
    { encoding: "utf8" }
  )
  const remaining = (check.stdout ?? "").trim()
  return {
    containerName: name,
    removed: remaining.length === 0,
    remaining,
    error: errorText
  }
}

export const createAdminPool = (port: number, database: string): Pool =>
  new Pool({
    connectionString: adminConnectionUrl(port, database),
    max: 3,
    application_name: `e2-tenant-isolation-admin-${database}`,
    connectionTimeoutMillis: 10_000
  })

export const createAppPool = (
  port: number,
  database: string,
  max: number,
  applicationName: string
): Pool =>
  new Pool({
    connectionString: appConnectionUrl(port, database),
    max,
    application_name: applicationName,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000
  })

export const bootstrapCluster = async (adminPostgres: Pool): Promise<void> => {
  await adminPostgres.query(`
    CREATE ROLE ${APP_ROLE} LOGIN PASSWORD '${APP_PASSWORD}'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS
  `)
  await adminPostgres.query(`CREATE DATABASE ${DB_RLS}`)
  await adminPostgres.query(`CREATE DATABASE ${DB_APP}`)
}

const timed = async <A>(run: () => Promise<A>): Promise<{ value: A; ms: number }> => {
  const start = performance.now()
  const value = await run()
  return { value, ms: performance.now() - start }
}

export const seedDatabase = async (
  admin: Pool,
  options: SeedOptions
): Promise<SeedTimings> => {
  const totalStart = performance.now()
  const schema = await timed(async () => {
    await admin.query(`
      CREATE TABLE customers (
        id bigint NOT NULL,
        tenant_id text NOT NULL,
        email text NOT NULL,
        name text NOT NULL
      );
      CREATE TABLE orders (
        id bigint NOT NULL,
        tenant_id text NOT NULL,
        customer_id bigint NOT NULL,
        order_no text NOT NULL,
        contact_email text NOT NULL,
        status text NOT NULL,
        amount_cents bigint NOT NULL,
        created_at timestamptz NOT NULL
      );
    `)
  })
  const customersSeed = await timed(async () => {
    await admin.query(
      `
      INSERT INTO customers (id, tenant_id, email, name)
      SELECT g, $1, 'customer-' || g || '@example.test', 'Customer A ' || g
      FROM generate_series(1, $3::int) AS g
      UNION ALL
      SELECT g + $3::int, $2, 'customer-' || g || '@example.test', 'Customer B ' || g
      FROM generate_series(1, $3::int) AS g
      `,
      [TENANT_A, TENANT_B, CUSTOMERS_PER_TENANT]
    )
  })
  const ordersSeed = await timed(async () => {
    await admin.query(
      `
      INSERT INTO orders (id, tenant_id, customer_id, order_no, contact_email, status, amount_cents, created_at)
      SELECT
        g,
        $1,
        ((g - 1) % $3::int) + 1,
        'ORD-A-' || lpad(g::text, 6, '0'),
        'customer-' || (((g - 1) % $3::int) + 1) || '@example.test',
        CASE g % 3 WHEN 0 THEN 'paid' WHEN 1 THEN 'pending_payment' ELSE 'completed' END,
        100 + ((g * 37) % 50000),
        timestamptz '2026-01-01 00:00:00+00' + ((g % 86400) * interval '1 second')
      FROM generate_series(1, $2::bigint) AS g
      `,
      [TENANT_A, ORDERS_PER_TENANT, CUSTOMERS_PER_TENANT]
    )
    await admin.query(
      `
      INSERT INTO orders (id, tenant_id, customer_id, order_no, contact_email, status, amount_cents, created_at)
      SELECT
        g + $2::bigint,
        $1,
        $3::int + (((g - 1) % $3::int) + 1),
        'ORD-B-' || lpad(g::text, 6, '0'),
        'customer-' || (((g - 1) % $3::int) + 1) || '@example.test',
        CASE (g + 1) % 3 WHEN 0 THEN 'paid' WHEN 1 THEN 'pending_payment' ELSE 'completed' END,
        200 + (((g + 7) * 41 + 17) % 50000),
        timestamptz '2026-01-01 02:00:00+00' + ((g % 86400) * interval '1 second')
      FROM generate_series(1, $2::bigint) AS g
      `,
      [TENANT_B, ORDERS_PER_TENANT, CUSTOMERS_PER_TENANT]
    )
  })
  const constraints = await timed(async () => {
    await admin.query(`
      ALTER TABLE customers ADD PRIMARY KEY (id);
      ALTER TABLE orders ADD PRIMARY KEY (id);
      ALTER TABLE customers ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
      ALTER TABLE orders ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY;
      SELECT setval(pg_get_serial_sequence('customers', 'id'), ${CUSTOMERS_PER_TENANT * 2}, true);
      SELECT setval(pg_get_serial_sequence('orders', 'id'), ${ORDERS_PER_TENANT * 2}, true);
      CREATE INDEX orders_tenant_id_id_idx ON orders (tenant_id, id);
      CREATE INDEX orders_contact_email_idx ON orders (contact_email);
      CREATE INDEX customers_tenant_id_email_idx ON customers (tenant_id, email);
      CREATE INDEX customers_email_idx ON customers (email);
    `)
  })
  const analyze = await timed(async () => {
    await admin.query("ANALYZE orders; ANALYZE customers;")
  })
  const grants = await timed(async () => {
    await admin.query(`
      GRANT CONNECT ON DATABASE ${options.database} TO ${APP_ROLE};
      GRANT USAGE ON SCHEMA public TO ${APP_ROLE};
      GRANT SELECT, INSERT, UPDATE, DELETE ON orders, customers TO ${APP_ROLE};
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${APP_ROLE};
    `)
  })
  const rls = await timed(async () => {
    if (!options.enableRls) {
      return
    }
    await admin.query(`
      ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
      ALTER TABLE orders FORCE ROW LEVEL SECURITY;
      ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
      ALTER TABLE customers FORCE ROW LEVEL SECURITY;
      CREATE POLICY orders_tenant_isolation ON orders FOR ALL TO ${APP_ROLE}
        USING (tenant_id = current_setting('app.tenant_id', true))
        WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
      CREATE POLICY customers_tenant_isolation ON customers FOR ALL TO ${APP_ROLE}
        USING (tenant_id = current_setting('app.tenant_id', true))
        WITH CHECK (tenant_id = current_setting('app.tenant_id', true));
    `)
  })
  return {
    schemaMs: schema.ms,
    seedCustomersMs: customersSeed.ms,
    seedOrdersMs: ordersSeed.ms,
    constraintsAndIndexesMs: constraints.ms,
    analyzeMs: analyze.ms,
    grantsMs: grants.ms,
    rlsMs: rls.ms,
    totalSqlMs: performance.now() - totalStart
  }
}

export const readBaseline = async (pool: Pool): Promise<BaselineSummary> => {
  const orders = await pool.query<{
    tenant_id: string
    order_count: number
    amount_sum: number
    customer_count: number
  }>(
    `
    SELECT
      o.tenant_id,
      count(*)::int AS order_count,
      sum(o.amount_cents)::bigint AS amount_sum,
      (SELECT count(*)::int FROM customers c WHERE c.tenant_id = o.tenant_id) AS customer_count
    FROM orders o
    GROUP BY o.tenant_id
    ORDER BY o.tenant_id
    `
  )
  const tenants = orders.rows.map((row) => ({
    tenantId: row.tenant_id,
    orderCount: row.order_count,
    orderAmountSum: row.amount_sum,
    customerCount: row.customer_count
  }))
  return {
    tenants,
    totalOrders: tenants.reduce((sum, row) => sum + row.orderCount, 0),
    totalAmount: tenants.reduce((sum, row) => sum + row.orderAmountSum, 0),
    totalCustomers: tenants.reduce((sum, row) => sum + row.customerCount, 0)
  }
}

export const verifyAppRole = async (
  appPool: Pool,
  database: string
): Promise<RoleVerification> => {
  const result = await appPool.query<{
    current_user: string
    is_superuser: boolean
    bypass_rls: boolean
    orders_owner: string
    orders_rls_enabled: boolean
    orders_rls_forced: boolean
    customers_rls_enabled: boolean
    customers_rls_forced: boolean
    orders_policies: ReadonlyArray<string>
    customers_policies: ReadonlyArray<string>
  }>(`
    SELECT
      current_user::text AS current_user,
      (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS is_superuser,
      (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypass_rls,
      (SELECT tableowner FROM pg_tables WHERE schemaname = 'public' AND tablename = 'orders') AS orders_owner,
      (SELECT relrowsecurity FROM pg_class WHERE oid = 'orders'::regclass) AS orders_rls_enabled,
      (SELECT relforcerowsecurity FROM pg_class WHERE oid = 'orders'::regclass) AS orders_rls_forced,
      (SELECT relrowsecurity FROM pg_class WHERE oid = 'customers'::regclass) AS customers_rls_enabled,
      (SELECT relforcerowsecurity FROM pg_class WHERE oid = 'customers'::regclass) AS customers_rls_forced,
      COALESCE((SELECT array_agg(policyname ORDER BY policyname) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'orders'), ARRAY[]::text[]) AS orders_policies,
      COALESCE((SELECT array_agg(policyname ORDER BY policyname) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'customers'), ARRAY[]::text[]) AS customers_policies
  `)
  const row = result.rows[0]
  if (row === undefined) {
    throw new Error("role verification query returned no rows")
  }
  return {
    database,
    currentUser: row.current_user,
    isSuperuser: row.is_superuser,
    bypassRls: row.bypass_rls,
    ordersOwner: row.orders_owner,
    ordersRlsEnabled: row.orders_rls_enabled,
    ordersRlsForced: row.orders_rls_forced,
    customersRlsEnabled: row.customers_rls_enabled,
    customersRlsForced: row.customers_rls_forced,
    ordersPolicies: row.orders_policies,
    customersPolicies: row.customers_policies
  }
}
