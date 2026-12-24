import { HttpApiBuilder } from "@effect/platform"
import { NodeHttpServer, NodeRuntime } from "@effect/platform-node"
import { PgClient } from "@effect/sql-pg"
import { SqlClient } from "@effect/sql"
import { Effect, Layer, Redacted } from "effect"
import { createServer } from "node:http"
import { Api, OrdersLive } from "./api.ts"

const host = process.env.HOST ?? "127.0.0.1"
const port = Number(process.env.PORT ?? 3000)

const PgLive = PgClient.layer({
  url: Redacted.make(process.env.DATABASE_URL ?? "")
})

const InitLive = Layer.effectDiscard(
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    yield* sql`
      CREATE TABLE IF NOT EXISTS orders (
        id text PRIMARY KEY,
        tenant_id text NOT NULL,
        amount integer NOT NULL,
        items jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `
    yield* sql`CREATE INDEX IF NOT EXISTS orders_tenant_idx ON orders (tenant_id)`
  })
)

const ReadyLive = InitLive.pipe(Layer.provideMerge(PgLive))

const OrdersWithDbLive = OrdersLive.pipe(Layer.provide(ReadyLive))

const HttpLive = HttpApiBuilder.serve().pipe(
  Layer.provide(HttpApiBuilder.middlewareOpenApi({ path: "/openapi.json" })),
  Layer.provide(HttpApiBuilder.api(Api)),
  Layer.provide(OrdersWithDbLive),
  Layer.provide(NodeHttpServer.layer(createServer, { host, port })),
  Layer.tapErrorCause((cause) => Effect.logError("effect-v3 failed to start", cause))
)

Layer.launch(HttpLive).pipe(NodeRuntime.runMain)
