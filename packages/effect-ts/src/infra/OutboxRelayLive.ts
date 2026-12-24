import { Duration, Effect, Layer } from "effect"
import { AppConfig } from "../config/AppConfig.ts"
import { OutboxService } from "../application/outboxService.ts"
import { TenantDirectory } from "../application/identity.ts"

export const OutboxRelayLive = Layer.effectDiscard(
  Effect.gen(function*() {
    const outbox = yield* OutboxService
    const directory = yield* TenantDirectory
    const config = yield* AppConfig

    yield* Effect.forkScoped(
      Effect.gen(function*() {
        yield* Effect.log("outbox relay started")
        yield* Effect.addFinalizer(() => Effect.log("outbox relay stopped"))
        yield* Effect.forever(
          Effect.gen(function*() {
            const tenants = yield* directory.listActiveMerchants().pipe(
              Effect.catch((error) =>
                Effect.logWarning(`outbox relay could not list tenants: ${error._tag}`).pipe(
                  Effect.as([] as ReadonlyArray<{ readonly id: string }>)
                )
              )
            )
            for (const tenant of tenants) {
              yield* outbox.processDue(tenant.id).pipe(
                Effect.tap((result) =>
                  result.claimed > 0
                    ? Effect.log(
                        `outbox tenant=${tenant.id} claimed=${result.claimed} delivered=${result.delivered} retried=${result.retried} dead=${result.deadLettered}`
                      )
                    : Effect.void
                ),
                Effect.catch((error) =>
                  Effect.logWarning(`outbox relay failed for tenant=${tenant.id}: ${error._tag}`)
                )
              )
            }
            yield* Effect.sleep(Duration.millis(Math.max(config.outboxPollMs, 5)))
          })
        )
      })
    )
  })
)
