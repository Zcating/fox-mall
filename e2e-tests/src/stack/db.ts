import { execFileSync } from "child_process"
import { TestDatabaseUtils } from "@medusajs/test-utils"
import { Client } from "@medusajs/framework/pg"
import { E2E_ROOT } from "./paths"

export interface EphemeralDb {
  name: string
  url: string
  snapshot: () => Promise<void>
  restore: () => Promise<void>
  drop: () => Promise<void>
}

export async function readPublishableKey(databaseUrl: string): Promise<string> {
  const client = new Client({ connectionString: databaseUrl })
  await client.connect()
  try {
    const result = await client.query(
      "SELECT token FROM api_key WHERE type = 'publishable' ORDER BY created_at ASC LIMIT 1"
    )
    const token = result.rows[0]?.token
    if (!token) {
      throw new Error("No publishable API key found in the seeded e2e database")
    }
    return token as string
  } finally {
    await client.end()
  }
}

// Mirrors medusaIntegrationTestRunner: create a random-named database from the
// DB_* connection, migrate core + links, keep a template for fast reseed.
export async function createEphemeralDb(env: NodeJS.ProcessEnv): Promise<EphemeralDb> {
  const name = `mercur_e2e_${Date.now()}_${Math.floor(Math.random() * 1e6)}`
  const templateName = `${name}_template`
  const url = TestDatabaseUtils.getDatabaseURL(name)

  const dbUtils = TestDatabaseUtils.dbTestUtilFactory()
  await dbUtils.create(name)

  // Migrations + link sync run against the freshly created database. The medusa
  // CLI is invoked once (build step, not a long-running server) with the e2e
  // project as its directory so it loads e2e-tests/medusa-config.ts.
  execFileSync("medusa", ["db:migrate"], {
    cwd: E2E_ROOT,
    env: { ...env, DATABASE_URL: url },
    stdio: "inherit",
  })

  return {
    name,
    url,
    snapshot: () => dbUtils.snapshot({ databaseName: name, templateName }),
    restore: () => dbUtils.restore({ databaseName: name, templateName }),
    drop: async () => {
      await dbUtils.shutdown(name)
    },
  }
}
