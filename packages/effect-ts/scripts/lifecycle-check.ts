import { BunRuntime } from "@effect/platform-bun"
import { Effect, Fiber, Layer } from "effect"
import { AppLive } from "../src/transport/http/ServerApp.ts"

const port = Number(process.env["PORT"] ?? 8081)
const baseUrl = `http://127.0.0.1:${port}`

const fetchText = (url: string, attemptsLeft: number): Effect.Effect<{ status: number; body: string }, Error> =>
  Effect.tryPromise({
    try: async () => {
      const response = await fetch(url)
      return { status: response.status, body: await response.text() }
    },
    catch: (cause) => new Error(String(cause))
  }).pipe(
    Effect.catch(() =>
      attemptsLeft > 0
        ? Effect.flatMap(Effect.sleep("150 millis"), () => fetchText(url, attemptsLeft - 1))
        : Effect.fail(new Error(`no response from ${url}`))
    )
  )

const program = Effect.gen(function*() {
  const serverFiber = yield* Effect.forkChild(Layer.launch(AppLive))

  const live = yield* fetchText(`${baseUrl}/health/live`, 60)
  yield* Effect.log(`GET /health/live -> ${live.status} ${live.body}`)

  const ready = yield* fetchText(`${baseUrl}/health/ready`, 10)
  yield* Effect.log(`GET /health/ready -> ${ready.status} ${ready.body}`)

  const openapi = yield* fetchText(`${baseUrl}/openapi.json`, 10)
  yield* Effect.log(`GET /openapi.json -> ${openapi.status} bytes=${openapi.body.length}`)

  yield* Fiber.interrupt(serverFiber)
  yield* Effect.log("server fiber interrupted; scope closed")

  const afterStop = yield* fetchText(`${baseUrl}/health/live`, 0).pipe(Effect.flip)
  yield* Effect.log(`GET /health/live after shutdown -> refused (${afterStop.message})`)
})

program.pipe(BunRuntime.runMain)
