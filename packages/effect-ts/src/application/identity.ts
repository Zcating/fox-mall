import { Context, type Effect } from "effect"
import type { AppError } from "../domain/errors.ts"
import type {
  Actor,
  IdpIdentity,
  LoginInput,
  LoginResponse,
  ProvisionTenantInput,
  ProvisionTenantResult,
  RegisterCustomerInput,
  RequestContext,
  Role,
  Tenant
} from "../domain/identity.ts"

export interface AuthMeta {
  readonly authorization: string | undefined
  readonly tenantSlug: string | undefined
  readonly host: string | undefined
  readonly requestId: string
}

export class AuthService extends Context.Service<
  AuthService,
  {
    login(input: LoginInput): Effect.Effect<LoginResponse, AppError>
    registerCustomer(meta: AuthMeta, input: RegisterCustomerInput): Effect.Effect<Actor, AppError>
    registerStorefrontCustomer(
      input: RegisterCustomerInput,
      requestId?: string
    ): Effect.Effect<Actor, AppError>
    authenticate(
      meta: AuthMeta,
      options: { readonly homeTenantOnly: boolean }
    ): Effect.Effect<RequestContext, AppError>
  }
>()("effect-ts/application/AuthService") {}

export class IdpAdapter extends Context.Service<
  IdpAdapter,
  {
    readonly name: string
    signIn(input: LoginInput): Effect.Effect<IdpIdentity, AppError>
    createIdentity(input: {
      readonly tenantId: string
      readonly username: string
      readonly password: string
      readonly email: string
      readonly name: string
      readonly roles: ReadonlyArray<Role>
    }): Effect.Effect<{ readonly subject: string }, AppError>
  }
>()("effect-ts/application/IdpAdapter") {}

export interface SessionPayload {
  readonly userId: string
  readonly tenantId: string
  readonly roles: ReadonlyArray<Role>
}

export class SessionTokens extends Context.Service<
  SessionTokens,
  {
    issue(payload: SessionPayload): Effect.Effect<{ readonly token: string; readonly expiresAtMs: number }, AppError>
    verify(token: string): Effect.Effect<SessionPayload, AppError>
  }
>()("effect-ts/application/SessionTokens") {}

export class TenantResolver extends Context.Service<
  TenantResolver,
  {
    resolveActive(tenantSlug: string | undefined, host: string | undefined): Effect.Effect<Tenant, AppError>
    resolveAny(tenantSlug: string | undefined, host: string | undefined, fallbackTenantId: string | undefined): Effect.Effect<Tenant, AppError>
  }
>()("effect-ts/application/TenantResolver") {}

export class TenantDirectory extends Context.Service<
  TenantDirectory,
  {
    listActiveMerchants(): Effect.Effect<ReadonlyArray<Tenant>, AppError>
    findBySlug(slug: string): Effect.Effect<Tenant | undefined, AppError>
    findById(id: string): Effect.Effect<Tenant | undefined, AppError>
  }
>()("effect-ts/application/TenantDirectory") {}

export class TenantService extends Context.Service<
  TenantService,
  {
    provisionByPlatform(ctx: RequestContext, input: ProvisionTenantInput): Effect.Effect<ProvisionTenantResult, AppError>
    createPendingMerchant(input: {
      readonly slug: string
      readonly name: string
      readonly adminEmail: string
      readonly adminName: string
      readonly adminPassword: string
      readonly idempotencyKey: string
    }): Effect.Effect<ProvisionTenantResult, AppError>
    activateMerchant(ctx: RequestContext, tenantId: string): Effect.Effect<Tenant, AppError>
    rejectMerchant(ctx: RequestContext, tenantId: string): Effect.Effect<Tenant, AppError>
    listTenants(ctx: RequestContext): Effect.Effect<ReadonlyArray<Tenant>, AppError>
  }
>()("effect-ts/application/TenantService") {}

export type { Actor }
