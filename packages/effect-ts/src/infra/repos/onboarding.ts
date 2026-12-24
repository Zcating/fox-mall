import { Effect, Layer, Schema } from "effect"
import { SqlClient, SqlError } from "effect/sql"
import { CurrentSql } from "../db/Database.ts"
import { parseJson, toJsonText } from "./util.ts"
import { ConflictError, NotFoundError, PersistenceError, type AppError } from "../../domain/errors.ts"
import {
  ApplicationStatus,
  MerchantApplication,
  QualificationInfo,
  QualificationStatus,
  type MerchantQualification
} from "../../domain/onboarding.ts"
import { OnboardingRepo } from "../../application/ports.ts"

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

const isUniqueViolation = (error: unknown): boolean =>
  error instanceof SqlError.SqlError && error.reason._tag === "UniqueViolation"

const applicationRowSchema = Schema.Struct({
  id: Schema.String,
  tenant_id: Schema.String,
  company_name: Schema.String,
  contact_email: Schema.String,
  qualification: Schema.String,
  status: ApplicationStatus,
  review_note: Schema.NullOr(Schema.String),
  reviewed_by: Schema.NullOr(Schema.String),
  idempotency_key: Schema.String,
  submitted_at_ms: Schema.Number,
  reviewed_at_ms: Schema.NullOr(Schema.Number)
})

type ApplicationRow = typeof applicationRowSchema.Type

const applicationColumns = `
  id, tenant_id, company_name, contact_email, qualification::text AS qualification,
  status, review_note, reviewed_by, idempotency_key,
  submitted_at_ms::double precision AS submitted_at_ms,
  reviewed_at_ms::double precision AS reviewed_at_ms
`

const decodeApplicationRow = (row: unknown): MerchantApplication => {
  const decoded = Schema.decodeUnknownSync(applicationRowSchema)(row)
  const qualification = Schema.decodeUnknownSync(QualificationInfo)(parseJson(decoded.qualification))
  return {
    id: decoded.id,
    tenantId: decoded.tenant_id,
    companyName: decoded.company_name,
    contactEmail: decoded.contact_email,
    qualification,
    status: decoded.status,
    reviewNote: decoded.review_note,
    reviewedBy: decoded.reviewed_by,
    idempotencyKey: decoded.idempotency_key,
    submittedAtMs: decoded.submitted_at_ms,
    reviewedAtMs: decoded.reviewed_at_ms
  }
}

const qualificationRowSchema = Schema.Struct({
  tenant_id: Schema.String,
  license_no: Schema.String,
  license_type: Schema.String,
  status: QualificationStatus,
  note: Schema.NullOr(Schema.String),
  updated_at_ms: Schema.Number
})

type QualificationRow = typeof qualificationRowSchema.Type

const qualificationColumns = `
  tenant_id, license_no, license_type, status, note,
  updated_at_ms::double precision AS updated_at_ms
`

const decodeQualificationRow = (row: unknown): MerchantQualification => {
  const decoded = Schema.decodeUnknownSync(qualificationRowSchema)(row)
  return {
    tenantId: decoded.tenant_id,
    licenseNo: decoded.license_no,
    licenseType: decoded.license_type,
    status: decoded.status,
    note: decoded.note,
    updatedAtMs: decoded.updated_at_ms
  }
}

export const OnboardingRepoLive = Layer.effect(
  OnboardingRepo,
  Effect.gen(function*() {
    const insertApplication: OnboardingRepo["Service"]["insertApplication"] = (application) =>
      withSql((sql) =>
        sql`
          INSERT INTO merchant_applications (
            id, tenant_id, company_name, contact_email, qualification, status,
            review_note, reviewed_by, idempotency_key, submitted_at_ms, reviewed_at_ms
          ) VALUES (
            ${application.id}, ${application.tenantId}, ${application.companyName}, ${application.contactEmail},
            ${toJsonText(application.qualification)}::jsonb, ${application.status},
            ${application.reviewNote}, ${application.reviewedBy}, ${application.idempotencyKey},
            ${application.submittedAtMs}, ${application.reviewedAtMs}
          )
        `.pipe(
          Effect.asVoid,
          Effect.mapError((error) =>
            isUniqueViolation(error)
              ? new ConflictError({ message: `application already exists for tenant ${application.tenantId}` })
              : error
          )
        )
      )

    const findApplicationById: OnboardingRepo["Service"]["findApplicationById"] = (id) =>
      withSql((sql) =>
        sql.unsafe<ApplicationRow>(
          `SELECT ${applicationColumns} FROM merchant_applications WHERE id = $1`,
          [id]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeApplicationRow(rows[0]))))
      )

    const findApplicationByTenantId: OnboardingRepo["Service"]["findApplicationByTenantId"] = (tenantId) =>
      withSql((sql) =>
        sql.unsafe<ApplicationRow>(
          `SELECT ${applicationColumns} FROM merchant_applications WHERE tenant_id = $1`,
          [tenantId]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeApplicationRow(rows[0]))))
      )

    const listApplications: OnboardingRepo["Service"]["listApplications"] = (status) =>
      withSql((sql) =>
        sql.unsafe<ApplicationRow>(
          `SELECT ${applicationColumns} FROM merchant_applications
           WHERE ($1::text IS NULL OR status = $1)
           ORDER BY submitted_at_ms ASC, id ASC`,
          [status ?? null]
        ).pipe(Effect.map((rows) => rows.map(decodeApplicationRow)))
      )

    const updateApplicationReview: OnboardingRepo["Service"]["updateApplicationReview"] = (
      id,
      status,
      reviewNote,
      reviewedBy,
      reviewedAtMs
    ) =>
      withSql((sql) =>
        Effect.gen(function*() {
          yield* sql`
            UPDATE merchant_applications
            SET status = ${status}, review_note = ${reviewNote}, reviewed_by = ${reviewedBy}, reviewed_at_ms = ${reviewedAtMs}
            WHERE id = ${id}
          `
          const rows = yield* sql.unsafe<ApplicationRow>(
            `SELECT ${applicationColumns} FROM merchant_applications WHERE id = $1`,
            [id]
          )
          const row = rows[0]
          if (row === undefined) {
            return yield* Effect.fail(new NotFoundError({ resource: "merchant_application", id }))
          }
          return decodeApplicationRow(row)
        })
      )

    const upsertQualification: OnboardingRepo["Service"]["upsertQualification"] = (qualification) =>
      withSql((sql) =>
        sql`
          INSERT INTO merchant_qualifications (
            tenant_id, license_no, license_type, status, note, updated_at_ms
          ) VALUES (
            ${qualification.tenantId}, ${qualification.licenseNo}, ${qualification.licenseType},
            ${qualification.status}, ${qualification.note}, ${qualification.updatedAtMs}
          )
          ON CONFLICT (tenant_id) DO UPDATE SET
            license_no = EXCLUDED.license_no,
            license_type = EXCLUDED.license_type,
            status = EXCLUDED.status,
            note = EXCLUDED.note,
            updated_at_ms = EXCLUDED.updated_at_ms
        `.pipe(Effect.asVoid)
      )

    const findQualification: OnboardingRepo["Service"]["findQualification"] = (tenantId) =>
      withSql((sql) =>
        sql.unsafe<QualificationRow>(
          `SELECT ${qualificationColumns} FROM merchant_qualifications WHERE tenant_id = $1`,
          [tenantId]
        ).pipe(Effect.map((rows) => (rows[0] === undefined ? undefined : decodeQualificationRow(rows[0]))))
      )

    const listQualifications: OnboardingRepo["Service"]["listQualifications"] = () =>
      withSql((sql) =>
        sql.unsafe<QualificationRow>(
          `SELECT ${qualificationColumns} FROM merchant_qualifications ORDER BY tenant_id ASC`
        ).pipe(Effect.map((rows) => rows.map(decodeQualificationRow)))
      )

    return OnboardingRepo.of({
      insertApplication,
      findApplicationById,
      findApplicationByTenantId,
      listApplications,
      updateApplicationReview,
      upsertQualification,
      findQualification,
      listQualifications
    })
  })
)

export const OnboardingReposLive = OnboardingRepoLive
