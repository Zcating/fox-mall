import { loadEnv } from "./env"
import { createEphemeralDb, readPublishableKey, type EphemeralDb } from "./db"
import { startMedusa, type MedusaHandle } from "./medusa"
import { startDashboard, type DashboardHandle } from "./dashboard"
import { startStorefront, type StorefrontHandle } from "./storefront"
import { runSeed, DEFAULT_SEED_EXEC } from "./seed"
import { ADMIN_HOST_DIR, VENDOR_HOST_DIR } from "./paths"

export interface StartStackOptions {
  seedExec?: string
}

export interface Stack {
  medusa: MedusaHandle
  admin: DashboardHandle
  vendor: DashboardHandle
  storefront: StorefrontHandle
  db: EphemeralDb
  urls: {
    medusa: string
    admin: string
    vendor: string
    storefront: string
  }
  reseed: () => Promise<void>
  shutdownAll: () => Promise<void>
}

export async function startStack(
  options: StartStackOptions = {}
): Promise<Stack> {
  const seedExec = options.seedExec ?? DEFAULT_SEED_EXEC
  loadEnv()

  const getPort = (await import("get-port")).default
  const medusaPort = await getPort()
  const used = [medusaPort]
  const adminPort = await getPort({ exclude: used })
  used.push(adminPort)
  const vendorPort = await getPort({ exclude: used })
  used.push(vendorPort)
  const storefrontPort = await getPort({ exclude: used })
  const adminOrigin = `http://localhost:${adminPort}`
  const vendorOrigin = `http://localhost:${vendorPort}`

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: "test",
    STORE_CORS: "*",
    ADMIN_CORS: adminOrigin,
    VENDOR_CORS: vendorOrigin,
    AUTH_CORS: `${adminOrigin},${vendorOrigin}`,
  }

  const db = await createEphemeralDb(env)
  env.DATABASE_URL = db.url

  let medusa: MedusaHandle | undefined
  let admin: DashboardHandle | undefined
  let vendor: DashboardHandle | undefined
  let storefront: StorefrontHandle | undefined

  try {
    runSeed(env, seedExec)
    const publishableKey = await readPublishableKey(db.url)

    medusa = await startMedusa(env, medusaPort)

    ;[admin, vendor, storefront] = await Promise.all([
      startDashboard({
        root: ADMIN_HOST_DIR,
        port: adminPort,
        backendUrl: medusa.url,
        vendorUrl: vendorOrigin,
      }),
      startDashboard({
        root: VENDOR_HOST_DIR,
        port: vendorPort,
        backendUrl: medusa.url,
      }),
      startStorefront({
        port: storefrontPort,
        medusaUrl: medusa.url,
        publishableKey,
        vendorUrl: vendorOrigin,
      }),
    ])
  } catch (error) {
    await Promise.allSettled([
      admin?.close(),
      vendor?.close(),
      storefront?.close(),
    ])
    await medusa?.shutdown()
    await db.drop()
    throw error
  }

  const shutdownAll = async () => {
    await Promise.allSettled([
      admin.close(),
      vendor.close(),
      storefront.close(),
    ])
    await medusa.shutdown()
    await db.drop()
  }

  const reseed = async () => {
    await db.restore()
    runSeed(env, seedExec)
  }

  return {
    medusa,
    admin,
    vendor,
    storefront,
    db,
    urls: {
      medusa: medusa.url,
      admin: admin.url,
      vendor: vendor.url,
      storefront: storefront.url,
    },
    reseed,
    shutdownAll,
  }
}
