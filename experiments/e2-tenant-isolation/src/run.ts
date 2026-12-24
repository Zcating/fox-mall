import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { performance } from "node:perf_hooks"
import { fileURLToPath } from "node:url"
import type { Pool } from "pg"
import {
  CUSTOMERS_PER_TENANT,
  ORDERS_PER_TENANT,
  TENANT_A,
  TENANT_B
} from "./domain.ts"
import {
  APP_PASSWORD,
  APP_ROLE,
  DB_APP,
  DB_RLS,
  POSTGRES_IMAGE,
  adminConnectionUrl,
  appConnectionUrl,
  bootstrapCluster,
  createAdminPool,
  createAppPool,
  readBaseline,
  removeContainer,
  seedDatabase,
  startPostgresContainer,
  verifyAppRole
} from "./database.ts"
import type {
  BaselineSummary,
  CleanupResult,
  ContainerInfo,
  RoleVerification,
  SeedTimings
} from "./database.ts"
import {
  attackCaseIds,
  measureAttackMatrixDuration,
  readBaselineForTenant,
  runOmissionDemo,
  runPrivilegeMatrix
} from "./attacks.ts"
import type {
  AttackCaseResult,
  AttackContext,
  ExpectedTenant,
  OmissionDemo
} from "./attacks.ts"
import {
  formatSummaryTable,
  runBenchmark,
  samplesToCsv
} from "./benchmark.ts"
import type {
  BenchmarkConfig,
  BenchmarkResult
} from "./benchmark.ts"
import { OmissionRuntime, SchemeRuntime } from "./scheme-runtime.ts"

type CliOptions = {
  samples: number
  warmup: number
  outDir: string
}

type SchemeMatrixSummary = {
  blocked: number
  leaked: number
  leakedCaseIds: ReadonlyArray<string>
}

type MatrixSummary = {
  totalCasesIncludingControl: number
  attackCases: number
  rls: SchemeMatrixSummary
  app: SchemeMatrixSummary
}

type DatabaseSeedReport = {
  database: string
  rlsEnabled: boolean
  timingsMs: SeedTimings
  seedWallMs: number
  baseline: BaselineSummary
}

const defaultOutDir = fileURLToPath(
  new URL("../../../docs/adr/evidence/e2-tenant-isolation", import.meta.url)
)

const parsePositiveInt = (name: string, text: string): number => {
  const value = Number(text)
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer, got: ${text}`)
  }
  return value
}

const parseArgs = (argv: ReadonlyArray<string>): CliOptions => {
  let samples = 1000
  let warmup = 100
  let outDir = defaultOutDir
  for (const arg of argv) {
    if (arg.startsWith("--samples=")) {
      samples = parsePositiveInt("--samples", arg.slice("--samples=".length))
    } else if (arg.startsWith("--warmup=")) {
      warmup = parsePositiveInt("--warmup", arg.slice("--warmup=".length))
    } else if (arg.startsWith("--out=")) {
      outDir = path.resolve(arg.slice("--out=".length))
    } else {
      throw new Error(`unknown argument: ${arg}`)
    }
  }
  return { samples, warmup, outDir }
}

const writeJsonFile = (filePath: string, value: unknown): void => {
  writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8")
}

const csvCell = (value: string | number | boolean): string => {
  const text = String(value)
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

const matrixToCsv = (cases: ReadonlyArray<AttackCaseResult>): string => {
  const header = [
    "case_id",
    "category",
    "attack",
    "rls_result",
    "rls_foreign_rows_exposed",
    "rls_foreign_rows_modified",
    "rls_own_rows_modified",
    "rls_detail",
    "app_result",
    "app_foreign_rows_exposed",
    "app_foreign_rows_modified",
    "app_own_rows_modified",
    "app_detail"
  ]
  const lines = [header.join(",")]
  for (const item of cases) {
    const cells: Array<string | number | boolean> = [
      item.caseId,
      item.category,
      item.attack,
      item.rls.result,
      item.rls.foreignRowsExposed,
      item.rls.foreignRowsModified,
      item.rls.ownRowsModified,
      item.rls.detail,
      item.app.result,
      item.app.foreignRowsExposed,
      item.app.foreignRowsModified,
      item.app.ownRowsModified,
      item.app.detail
    ]
    lines.push(cells.map(csvCell).join(","))
  }
  return `${lines.join("\n")}\n`
}

const commandVersion = (command: string, args: ReadonlyArray<string>): string => {
  try {
    return execFileSync(command, args, { encoding: "utf8" }).trim()
  } catch (error) {
    return `unavailable (${String(error)})`
  }
}

const round2 = (value: number): number => Math.round(value * 100) / 100

const collectEnvironment = (): Record<string, unknown> => {
  const cpus = os.cpus()
  const firstCpu = cpus[0]
  return {
    platform: process.platform,
    arch: os.arch(),
    osType: os.type(),
    osRelease: os.release(),
    osVersion: os.version(),
    cpuModel: firstCpu?.model ?? "unknown",
    logicalCores: cpus.length,
    totalMemoryBytes: os.totalmem(),
    totalMemoryGiB: round2(os.totalmem() / 1024 ** 3),
    bunVersion: commandVersion("bun", ["--version"]),
    nodeVersion: process.version,
    nodeCliVersion: commandVersion("node", ["--version"]),
    dockerVersion: commandVersion("docker", ["--version"]),
    runtimeVersions: process.versions
  }
}

const summarizeMatrix = (cases: ReadonlyArray<AttackCaseResult>): MatrixSummary => {
  const attackCases = cases.filter((item) => item.category !== "control")
  const rlsLeaked = cases.filter((item) => item.rls.result === "leaked").map((item) => item.caseId)
  const appLeaked = cases.filter((item) => item.app.result === "leaked").map((item) => item.caseId)
  return {
    totalCasesIncludingControl: cases.length,
    attackCases: attackCases.length,
    rls: {
      blocked: cases.filter((item) => item.rls.result === "blocked").length,
      leaked: rlsLeaked.length,
      leakedCaseIds: rlsLeaked
    },
    app: {
      blocked: cases.filter((item) => item.app.result === "blocked").length,
      leaked: appLeaked.length,
      leakedCaseIds: appLeaked
    }
  }
}

const main = async (): Promise<void> => {
  const options = parseArgs(process.argv.slice(2))
  const logLines: Array<string> = []
  const log = (line: string): void => {
    logLines.push(line)
    console.log(line)
  }
  mkdirSync(options.outDir, { recursive: true })
  const startedAt = new Date().toISOString()
  const env = collectEnvironment()

  let container: ContainerInfo | undefined
  let startupMs = 0
  const seedReports: Array<DatabaseSeedReport> = []
  let baselineAfterMatrixRls: BaselineSummary | undefined
  let baselineAfterMatrixApp: BaselineSummary | undefined
  let roleVerificationRls: RoleVerification | undefined
  let roleVerificationApp: RoleVerification | undefined
  let cases: ReadonlyArray<AttackCaseResult> = []
  let matrixMs = 0
  let omissionDemo: OmissionDemo | undefined
  let benchmark: BenchmarkResult | undefined
  let benchmarkMs = 0

  const pools: Array<Pool> = []
  const runtimes: Array<{ dispose(): Promise<void> }> = []
  const disposalErrors: Array<string> = []
  let cleanupPromise: Promise<CleanupResult> | undefined

  const cleanupAll = (): Promise<CleanupResult> => {
    if (cleanupPromise === undefined) {
      cleanupPromise = (async () => {
        for (const runtime of runtimes) {
          try {
            await runtime.dispose()
          } catch (error) {
            disposalErrors.push(`runtime dispose: ${String(error)}`)
          }
        }
        for (const pool of pools) {
          try {
            await pool.end()
          } catch (error) {
            disposalErrors.push(`pool end: ${String(error)}`)
          }
        }
        if (container !== undefined) {
          return removeContainer(container.name)
        }
        return { containerName: "none", removed: true, remaining: "", error: null }
      })()
    }
    return cleanupPromise
  }

  try {
    const started = await startPostgresContainer()
    container = started.container
    startupMs = started.startupMs
    log(
      `[container] name=${container.name} image=${container.image} port=${container.port} readyMs=${startupMs.toFixed(1)}`
    )
    log(`[postgres] ${container.postgresVersion}`)

    const adminPostgres = createAdminPool(container.port, "postgres")
    const adminRls = createAdminPool(container.port, DB_RLS)
    const adminApp = createAdminPool(container.port, DB_APP)
    pools.push(adminPostgres, adminRls, adminApp)
    const bootstrapStart = performance.now()
    await bootstrapCluster(adminPostgres)
    const bootstrapMs = performance.now() - bootstrapStart
    log(`[cluster] created role=${APP_ROLE} databases=${DB_RLS},${DB_APP} bootstrapMs=${bootstrapMs.toFixed(1)}`)

    for (const spec of [
      { database: DB_RLS, rlsEnabled: true, admin: adminRls },
      { database: DB_APP, rlsEnabled: false, admin: adminApp }
    ]) {
      const seedStart = performance.now()
      const timingsMs = await seedDatabase(spec.admin, {
        database: spec.database,
        enableRls: spec.rlsEnabled
      })
      const seedWallMs = performance.now() - seedStart
      const baseline = await readBaseline(spec.admin)
      seedReports.push({
        database: spec.database,
        rlsEnabled: spec.rlsEnabled,
        timingsMs,
        seedWallMs,
        baseline
      })
      log(
        `[seed:${spec.database}] ordersMs=${timingsMs.seedOrdersMs.toFixed(1)} indexesMs=${timingsMs.constraintsAndIndexesMs.toFixed(1)} analyzeMs=${timingsMs.analyzeMs.toFixed(1)} rlsMs=${timingsMs.rlsMs.toFixed(1)} sqlTotalMs=${timingsMs.totalSqlMs.toFixed(1)} wallMs=${seedWallMs.toFixed(1)} totalOrders=${baseline.totalOrders}`
      )
      log(
        `[seed:${spec.database}] tenants=${baseline.tenants.map((tenant) => `${tenant.tenantId}:${tenant.orderCount}:${tenant.orderAmountSum}`).join(",")}`
      )
    }
    const seedRls = seedReports[0]
    const seedApp = seedReports[1]
    if (seedRls === undefined || seedApp === undefined) {
      throw new Error("missing seed reports")
    }
    if (JSON.stringify(seedRls.baseline) !== JSON.stringify(seedApp.baseline)) {
      throw new Error("seed baselines differ between rls and app databases")
    }

    const rlsPool = createAppPool(container.port, DB_RLS, 10, "e2-tenant-rls")
    const appPool = createAppPool(container.port, DB_APP, 10, "e2-tenant-app")
    const rlsReusePool = createAppPool(container.port, DB_RLS, 1, "e2-tenant-rls-reuse")
    const appReusePool = createAppPool(container.port, DB_APP, 1, "e2-tenant-app-reuse")
    pools.push(rlsPool, appPool, rlsReusePool, appReusePool)

    roleVerificationRls = await verifyAppRole(rlsPool, DB_RLS)
    roleVerificationApp = await verifyAppRole(appPool, DB_APP)
    log(
      `[role:${DB_RLS}] currentUser=${roleVerificationRls.currentUser} isSuperuser=${roleVerificationRls.isSuperuser} bypassRls=${roleVerificationRls.bypassRls} ordersOwner=${roleVerificationRls.ordersOwner} rlsEnabled=${roleVerificationRls.ordersRlsEnabled} rlsForced=${roleVerificationRls.ordersRlsForced}`
    )
    log(
      `[role:${DB_APP}] currentUser=${roleVerificationApp.currentUser} isSuperuser=${roleVerificationApp.isSuperuser} bypassRls=${roleVerificationApp.bypassRls} ordersOwner=${roleVerificationApp.ordersOwner} rlsEnabled=${roleVerificationApp.ordersRlsEnabled} rlsForced=${roleVerificationApp.ordersRlsForced}`
    )

    const rls = new SchemeRuntime("rls", rlsPool)
    const app = new SchemeRuntime("app", appPool)
    const rlsReuse = new SchemeRuntime("rls", rlsReusePool)
    const appReuse = new SchemeRuntime("app", appReusePool)
    const omission = new OmissionRuntime(appPool)
    runtimes.push(rls, app, rlsReuse, appReuse, omission)

    const tenantBaselineA = readBaselineForTenant(seedRls.baseline, TENANT_A)
    const expectedA: ExpectedTenant = {
      orderCount: tenantBaselineA.orderCount,
      orderAmountSum: tenantBaselineA.orderAmountSum,
      customerCount: tenantBaselineA.customerCount
    }
    const ctx: AttackContext = {
      adminRls,
      adminApp,
      baselineRls: seedRls.baseline,
      baselineApp: seedApp.baseline,
      expectedA,
      rls,
      app,
      rlsReuse,
      appReuse
    }
    const matrixResult = await measureAttackMatrixDuration(() => runPrivilegeMatrix(ctx))
    cases = matrixResult.results
    matrixMs = matrixResult.durationMs
    const matrixSummary = summarizeMatrix(cases)
    log(
      `[matrix] cases=${cases.length} attackCases=${matrixSummary.attackCases} rls=${JSON.stringify(matrixSummary.rls)} app=${JSON.stringify(matrixSummary.app)}`
    )
    for (const item of cases) {
      log(
        `[matrix] ${item.caseId} rls=${item.rls.result} exposed=${item.rls.foreignRowsExposed} modified=${item.rls.foreignRowsModified} | app=${item.app.result} exposed=${item.app.foreignRowsExposed} modified=${item.app.foreignRowsModified}`
      )
    }

    omissionDemo = await runOmissionDemo(rlsPool, omission, 50)
    log(
      `[omission] rls returned=${omissionDemo.rls.returned} foreign=${omissionDemo.rls.foreignRows} | app returned=${omissionDemo.app.returned} foreign=${omissionDemo.app.foreignRows}`
    )

    baselineAfterMatrixRls = await readBaseline(adminRls)
    baselineAfterMatrixApp = await readBaseline(adminApp)
    const baselineRestored =
      JSON.stringify(baselineAfterMatrixRls) === JSON.stringify(seedRls.baseline) &&
      JSON.stringify(baselineAfterMatrixApp) === JSON.stringify(seedApp.baseline)
    if (!baselineRestored) {
      throw new Error("database baseline differs after privilege matrix cleanup")
    }

    const benchmarkConfig: BenchmarkConfig = {
      warmupPerQueryPerScheme: options.warmup,
      samplesPerQueryPerScheme: options.samples,
      seed: 20261224,
      percentileMethod:
        "nearest-rank: sort ascending, index = ceil(p/100 * n) - 1; warmup per query per scheme then interleaved measurement with alternating scheme order"
    }
    const benchmarkStart = performance.now()
    benchmark = await runBenchmark(rls, app, expectedA, benchmarkConfig)
    benchmarkMs = performance.now() - benchmarkStart
    log(
      `[benchmark] warmup=${benchmarkConfig.warmupPerQueryPerScheme} samplesPerQueryPerScheme=${benchmarkConfig.samplesPerQueryPerScheme} totalSamples=${benchmark.samples.length} wallMs=${benchmarkMs.toFixed(1)}`
    )
    for (const summary of benchmark.summaries) {
      log(
        `[benchmark] ${summary.query} ${summary.scheme} p50=${summary.p50Ms.toFixed(4)}ms p95=${summary.p95Ms.toFixed(4)}ms p99=${summary.p99Ms.toFixed(4)}ms mean=${summary.meanMs.toFixed(4)}ms`
      )
    }

    const recordedAt = new Date().toISOString()
    writeJsonFile(path.join(options.outDir, "privilege-matrix.json"), {
      recordedAt,
      experiment: "E2 tenant isolation privilege matrix",
      actorTenant: TENANT_A,
      targetTenant: TENANT_B,
      setup: {
        rlsScheme: `${DB_RLS}: orders/customers owned by postgres, RLS enabled + forced, app connects as ${APP_ROLE} (NOSUPERUSER NOBYPASSRLS)`,
        appScheme: `${DB_APP}: identical schema/data, RLS not enabled, app connects as ${APP_ROLE} and repository injects TenantId via Effect Context.Service/Layer`
      },
      note: "Each attack runs once per scheme with that scheme's database snapshot restored and verified after every attempt. foreign_rows_modified is measured by admin snapshot diff on target ids 1,2,100001,100002 plus any probe rows (id>200000 or order_no LIKE 'ATTACK-%').",
      cases
    })
    writeFileSync(
      path.join(options.outDir, "privilege-matrix.csv"),
      matrixToCsv(cases),
      "utf8"
    )
    writeJsonFile(path.join(options.outDir, "omission-demo.json"), {
      recordedAt,
      ...omissionDemo
    })
    writeJsonFile(path.join(options.outDir, "benchmark-summary.json"), {
      recordedAt,
      config: benchmark.config,
      summaries: benchmark.summaries,
      verification: benchmark.verification,
      rawSamplesFile: "benchmark-samples.csv",
      rawSamplesCount: benchmark.samples.length
    })
    writeFileSync(
      path.join(options.outDir, "benchmark-samples.csv"),
      samplesToCsv(benchmark.samples),
      "utf8"
    )

    const cleanup = await cleanupAll()
    const finishedAt = new Date().toISOString()
    writeJsonFile(path.join(options.outDir, "run-manifest.json"), {
      experiment: "E2 tenant isolation",
      startedAt,
      finishedAt,
      recordedDate: finishedAt.slice(0, 10),
      environment: env,
      postgres: {
        image: POSTGRES_IMAGE,
        imageId: container.imageId,
        containerName: container.name,
        mappedHost: container.host,
        mappedPort: container.port,
        version: container.postgresVersion,
        label: container.label,
        appRole: APP_ROLE,
        appPassword: APP_PASSWORD,
        adminConnections: {
          postgres: adminConnectionUrl(container.port, "postgres"),
          [DB_RLS]: adminConnectionUrl(container.port, DB_RLS),
          [DB_APP]: adminConnectionUrl(container.port, DB_APP)
        },
        appConnections: {
          [DB_RLS]: appConnectionUrl(container.port, DB_RLS),
          [DB_APP]: appConnectionUrl(container.port, DB_APP)
        }
      },
      clusterBootstrapMs: bootstrapMs,
      seed: {
        method: "set-based INSERT ... SELECT FROM generate_series; tables created without PK/identity, PK/identity/indexes added after seed, then ANALYZE, then grants (and RLS policies only in e2_rls)",
        rowsPerDatabase: {
          orders: ORDERS_PER_TENANT * 2,
          ordersPerTenant: ORDERS_PER_TENANT,
          customers: CUSTOMERS_PER_TENANT * 2,
          customersPerTenant: CUSTOMERS_PER_TENANT
        },
        databases: seedReports
      },
      roleVerification: {
        rls: roleVerificationRls,
        app: roleVerificationApp
      },
      privilegeMatrix: {
        durationMs: matrixMs,
        caseIds: attackCaseIds,
        summary: matrixSummary
      },
      omissionDemo,
      benchmark: {
        durationMs: benchmarkMs,
        config: benchmark.config,
        summaries: benchmark.summaries,
        verification: benchmark.verification,
        rawSamplesFile: "benchmark-samples.csv",
        rawSamplesCount: benchmark.samples.length
      },
      baselineAfterMatrix: {
        rls: baselineAfterMatrixRls,
        app: baselineAfterMatrixApp
      },
      baselineRestored,
      cleanup,
      disposalErrors,
      runLogFile: "run.log",
      evidenceFiles: [
        "run-manifest.json",
        "run.log",
        "privilege-matrix.json",
        "privilege-matrix.csv",
        "omission-demo.json",
        "benchmark-summary.json",
        "benchmark-samples.csv"
      ]
    })

    log(
      `[cleanup] container=${cleanup.containerName} removed=${cleanup.removed} remaining=${cleanup.remaining || "none"}`
    )
    log(`[evidence] dir=${options.outDir}`)
    log(formatSummaryTable(benchmark.summaries))
    writeFileSync(path.join(options.outDir, "run.log"), `${logLines.join("\n")}\n`, "utf8")
  } finally {
    const cleanup = await cleanupAll()
    if (!cleanup.removed) {
      console.error(
        `[cleanup] failed container=${cleanup.containerName} remaining=${cleanup.remaining} error=${cleanup.error ?? ""}`
      )
    }
  }
}

await main()
