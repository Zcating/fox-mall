import { Effect, Layer, Schema } from "effect"
import { SqlClient, SqlError } from "effect/sql"
import { CurrentSql } from "../db/Database.ts"
import { mapUniqueViolation, parseJson, toJsonText } from "./util.ts"
import { PersistenceError, type AppError } from "../../domain/errors.ts"
import { Role, TenantKind, TenantStatus } from "../../domain/identity.ts"
import type { Actor, Tenant } from "../../domain/identity.ts"
import {
  IdpRepo,
  TenantsRepo,
  UsersRepo,
  type IdpIdentityRow
} from "../../application/ports.ts"

const withSql = <A>(
  fn: (sql: SqlClient.SqlClient) => Effect.Effect<A, SqlError.SqlError | AppError>
): Effect.Effect<A, AppError> =>
  Effect.gen(function*() {
    const sql = yield* CurrentSql
    if (sql === undefined) {
      return yield* Effect.die("no active database transaction")
    }
    return yield* fn(sql)
  }).pipe(
    Effect.mapError((error) =>
      error instanceof SqlError.SqlError
        ? new PersistenceError({ message: error.message })
        : error
    )
  )

const decodeRoles = (value: unknown): ReadonlyArray<Role> =>
  Schema.decodeUnknownSync(Schema.Array(Role))(value)

const tenantRowSchema = Schema.Struct({
  id: Schema.String,
  slug: Schema.String,
  name: Schema.String,
  kind: TenantKind,
  status: TenantStatus,
  provision_key: Schema.NullOr(Schema.String),
  created_at_ms: Schema.Number,
  updated_at_ms: Schema.Number
})

interface TenantRow {
  readonly id: string
  readonly slug: string
  readonly name: string
  readonly kind: string
  readonly status: string
  readonly provision_key: string | null
  readonly created_at_ms: number
  readonly updated_at_ms: number
}

const decodeTenantRow = (row: unknown): Tenant => {
  const decoded = Schema.decodeUnknownSync(tenantRowSchema)(row)
  return {
    id: decoded.id,
    slug: decoded.slug,
    name: decoded.name,
    kind: decoded.kind,
    status: decoded.status,
    createdAtMs: decoded.created_at_ms
  }
}

const tenantColumns = `
  id, slug, name, kind, status, provision_key,
  created_at_ms::double precision AS created_at_ms,
  updated_at_ms::double precision AS updated_at_ms
`

export const TenantsRepoLive = Layer.effect(
  TenantsRepo,
  Effect.gen(function*() {
    const findById: TenantsRepo["Service"]["findById"] = (id) =>
      withSql((sql) =>
        sql.unsafe<TenantRow>(
          `SELECT ${tenantColumns} FROM tenants WHERE id = $1`,
          [id]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeTenantRow(rows[0]))))
      )

    const findBySlug: TenantsRepo["Service"]["findBySlug"] = (slug) =>
      withSql((sql) =>
        sql.unsafe<TenantRow>(
          `SELECT ${tenantColumns} FROM tenants WHERE slug = $1`,
          [slug]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeTenantRow(rows[0]))))
      )

    const findByProvisionKey: TenantsRepo["Service"]["findByProvisionKey"] = (key) =>
      withSql((sql) =>
        sql.unsafe<TenantRow>(
          `SELECT ${tenantColumns} FROM tenants WHERE provision_key = $1`,
          [key]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeTenantRow(rows[0]))))
      )

    const insert: TenantsRepo["Service"]["insert"] = (input) =>
      withSql((sql) =>
        mapUniqueViolation(
          sql`
            INSERT INTO tenants (id, slug, name, kind, status, provision_key, created_at_ms, updated_at_ms)
            VALUES (
              ${input.id}, ${input.slug}, ${input.name}, ${input.kind}, ${input.status},
              ${input.provisionKey}, ${input.createdAtMs}, ${input.createdAtMs}
            )
          `.pipe(Effect.asVoid),
          "tenant slug or provision key already exists"
        ).pipe(
          Effect.as({
            id: input.id,
            slug: input.slug,
            name: input.name,
            kind: input.kind,
            status: input.status,
            createdAtMs: input.createdAtMs
          })
        )
      )

    const updateStatus: TenantsRepo["Service"]["updateStatus"] = (id, status, updatedAtMs) =>
      withSql((sql) =>
        sql`
          UPDATE tenants SET status = ${status}, updated_at_ms = ${updatedAtMs} WHERE id = ${id}
        `.pipe(Effect.asVoid)
      )

    const updateProvisionKey: TenantsRepo["Service"]["updateProvisionKey"] = (id, provisionKey, updatedAtMs) =>
      withSql((sql) =>
        mapUniqueViolation(
          sql`
            UPDATE tenants SET provision_key = ${provisionKey}, updated_at_ms = ${updatedAtMs} WHERE id = ${id}
          `.pipe(Effect.asVoid),
          "provision key already exists"
        )
      )

    const list: TenantsRepo["Service"]["list"] = () =>
      withSql((sql) =>
        sql.unsafe<TenantRow>(
          `SELECT ${tenantColumns} FROM tenants ORDER BY created_at_ms ASC, id ASC`,
          []
        ).pipe(Effect.map((rows) => rows.map(decodeTenantRow)))
      )

    return TenantsRepo.of({ findById, findBySlug, findByProvisionKey, insert, updateStatus, updateProvisionKey, list })
  })
)

const idpRowSchema = Schema.Struct({
  subject: Schema.String,
  tenant_id: Schema.String,
  email: Schema.String,
  name: Schema.String,
  roles: Schema.String,
  password_hash: Schema.String,
  disabled: Schema.Boolean
})

interface IdpRow {
  readonly subject: string
  readonly tenant_id: string
  readonly email: string
  readonly name: string
  readonly roles: string
  readonly password_hash: string
  readonly disabled: boolean
}

const decodeIdpRow = (row: unknown): IdpIdentityRow => {
  const decoded = Schema.decodeUnknownSync(idpRowSchema)(row)
  return {
    subject: decoded.subject,
    tenantId: decoded.tenant_id,
    email: decoded.email,
    name: decoded.name,
    roles: decodeRoles(parseJson(decoded.roles)),
    passwordHash: decoded.password_hash,
    disabled: decoded.disabled
  }
}

export const IdpRepoLive = Layer.effect(
  IdpRepo,
  Effect.gen(function*() {
    const insertIdentity: IdpRepo["Service"]["insertIdentity"] = (input) =>
      withSql((sql) =>
        mapUniqueViolation(
          sql`
            INSERT INTO mock_idp_identities (
              id, tenant_id, username, password_hash, subject, email, name, roles, created_at_ms
            ) VALUES (
              ${input.id}, ${input.tenantId}, ${input.username}, ${input.passwordHash}, ${input.subject},
              ${input.email}, ${input.name}, ${toJsonText(input.roles)}::jsonb, ${input.createdAtMs}
            )
          `.pipe(Effect.asVoid),
          "identity username or subject already exists"
        )
      )

    const findByUsername: IdpRepo["Service"]["findByUsername"] = (username) =>
      withSql((sql) =>
        sql<IdpRow>`
          SELECT subject, tenant_id, email, name, roles::text AS roles, password_hash, disabled
          FROM mock_idp_identities WHERE username = ${username}
        `.pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeIdpRow(rows[0]))))
      )

    return IdpRepo.of({ insertIdentity, findByUsername })
  })
)

const userRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  email: Schema.String,
  name: Schema.String,
  roles: Schema.String
})

interface UserRow {
  readonly id: string
  readonly tenant_id: string
  readonly email: string
  readonly name: string
  readonly roles: string
}

const decodeUserRow = (row: unknown): Actor => {
  const decoded = Schema.decodeUnknownSync(userRowSchema)(row)
  return {
    userId: decoded.id,
    tenantId: decoded.tenant_id,
    email: decoded.email,
    name: decoded.name,
    roles: decodeRoles(parseJson(decoded.roles))
  }
}

export const UsersRepoLive = Layer.effect(
  UsersRepo,
  Effect.gen(function*() {
    const insert: UsersRepo["Service"]["insert"] = (input) =>
      withSql((sql) => {
        const roles = decodeRoles(input.roles)
        return mapUniqueViolation(
          sql`
            INSERT INTO users (id, tenant_id, subject, email, name, roles, created_at_ms)
            VALUES (
              ${input.id}, ${input.tenantId}, ${input.subject}, ${input.email}, ${input.name},
              ${toJsonText(input.roles)}::jsonb, ${input.createdAtMs}
            )
          `.pipe(Effect.asVoid),
          "user already exists"
        ).pipe(
          Effect.as({
            userId: input.id,
            tenantId: input.tenantId,
            email: input.email,
            name: input.name,
            roles
          })
        )
      })

    const findBySubject: UsersRepo["Service"]["findBySubject"] = (subject) =>
      withSql((sql) =>
        sql<UserRow>`
          SELECT id, tenant_id, email, name, roles::text AS roles
          FROM users WHERE subject = ${subject}
        `.pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeUserRow(rows[0]))))
      )

    const findById: UsersRepo["Service"]["findById"] = (id) =>
      withSql((sql) =>
        sql<UserRow>`
          SELECT id, tenant_id, email, name, roles::text AS roles
          FROM users WHERE id = ${id}
        `.pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeUserRow(rows[0]))))
      )

    const listByTenant: UsersRepo["Service"]["listByTenant"] = (tenantId) =>
      withSql((sql) =>
        sql<UserRow>`
          SELECT id, tenant_id, email, name, roles::text AS roles
          FROM users WHERE tenant_id = ${tenantId}
          ORDER BY created_at_ms ASC, id ASC
        `.pipe(Effect.map((rows) => rows.map(decodeUserRow)))
      )

    return UsersRepo.of({ insert, findBySubject, findById, listByTenant })
  })
)

export const IdentityReposLive = Layer.mergeAll(TenantsRepoLive, IdpRepoLive, UsersRepoLive)
