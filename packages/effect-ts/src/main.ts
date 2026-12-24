import { BunRuntime } from "@effect/platform-bun"
import { Layer } from "effect"
import { AppLive } from "./transport/http/ServerApp.ts"

AppLive.pipe(Layer.launch, BunRuntime.runMain)
