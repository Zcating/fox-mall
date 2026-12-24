import { BunHttpServer, BunRuntime } from "@effect/platform-bun"
import { Effect, Layer } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { HttpRouter } from "effect/http"
import { Api, OrdersHandlers } from "./api.ts"
import { OrderRepoLive } from "./repo.ts"

const hostname = process.env.HOST ?? "127.0.0.1"
const port = Number(process.env.PORT ?? 3000)

const ApiLive = HttpApiBuilder.layer(Api, { openapiPath: "/openapi.json" }).pipe(
  Layer.provide(OrdersHandlers),
  Layer.provide(OrderRepoLive)
)

const ServerLive = BunHttpServer.layer({ hostname, port })

const ListeningLive = Layer.effectDiscard(
  Effect.log(`effect-v4-pglite listening on ${hostname}:${port}`)
)

Layer.launch(
  Layer.mergeAll(HttpRouter.serve(ApiLive), ListeningLive).pipe(Layer.provide(ServerLive))
).pipe(BunRuntime.runMain)
