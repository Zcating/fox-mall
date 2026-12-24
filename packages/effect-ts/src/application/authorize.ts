import { Effect } from "effect"
import { ForbiddenError } from "../domain/errors.ts"
import { hasPermission, isPlatformActor, type Permission, type RequestContext } from "../domain/identity.ts"
import type { AuditService } from "./audit.ts"

export interface AuthorizeOptions {
  readonly action: string
  readonly objectType: string
  readonly objectId: string
  readonly platformOnly?: boolean
  readonly allowInactiveTenant?: boolean
}

export const authorize = (
  audit: AuditService["Service"],
  ctx: RequestContext,
  permission: Permission,
  options: AuthorizeOptions
): Effect.Effect<void, ForbiddenError> =>
  Effect.gen(function*() {
    const deny = (reason: string) =>
      Effect.gen(function*() {
        yield* audit.recordRejectedFor(ctx, {
          tenantId: ctx.tenant.id,
          action: options.action,
          objectType: options.objectType,
          objectId: options.objectId,
          result: "failure",
          details: { reason, permission }
        })
        return yield* new ForbiddenError({ message: `${reason} (${options.action})` })
      })

    if (!hasPermission(ctx.actor.roles, permission)) {
      return yield* deny("missing_permission")
    }
    if (options.platformOnly === true && !isPlatformActor(ctx.actor.roles)) {
      return yield* deny("platform_role_required")
    }
    const sameTenant = ctx.actor.tenantId === ctx.tenant.id
    if (!sameTenant && !isPlatformActor(ctx.actor.roles)) {
      return yield* deny("cross_tenant_forbidden")
    }
    if (ctx.tenant.status !== "active" && options.allowInactiveTenant !== true) {
      return yield* deny("tenant_not_active")
    }
  })
