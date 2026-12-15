import { execFileSync } from "child_process"
import { existsSync } from "fs"
import { resolve } from "path"
import { STOREFRONT_DIR, STOREFRONT_LOCALE } from "./paths"
import { killProcessTree, spawnProcess } from "./process"

export interface StorefrontHandle {
  url: string
  port: number
  close: () => Promise<void>
}

interface StartStorefrontOptions {
  port: number
  medusaUrl: string
  publishableKey: string
  vendorUrl: string
}

async function waitForServer(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { redirect: "follow" })
      if (res.ok) {
        return
      }
    } catch {
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`Storefront did not become ready at ${url} within ${timeoutMs}ms`)
}

function ensureStorefrontBuild(): void {
  const entry = resolve(STOREFRONT_DIR, ".output", "server", "index.mjs")
  if (existsSync(entry)) {
    return
  }
  execFileSync("bun", ["run", "build"], {
    cwd: STOREFRONT_DIR,
    env: { ...process.env, NODE_ENV: "production" },
    stdio: "inherit",
  })
}

export async function startStorefront({
  port,
  medusaUrl,
  publishableKey,
  vendorUrl,
}: StartStorefrontOptions): Promise<StorefrontHandle> {
  ensureStorefrontBuild()

  const url = `http://localhost:${port}`
  const child = spawnProcess("node", [".output/server/index.mjs"], {
    cwd: STOREFRONT_DIR,
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(port),
      HOST: "localhost",
      MEDUSA_BACKEND_URL: medusaUrl,
      MEDUSA_PUBLISHABLE_KEY: publishableKey,
      NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY: publishableKey,
      NEXT_PUBLIC_BASE_URL: url,
      NEXT_PUBLIC_DEFAULT_REGION: STOREFRONT_LOCALE,
      NEXT_PUBLIC_SITE_NAME: "fox-mall E2E",
      NEXT_PUBLIC_STRIPE_KEY: "supersecret",
      NEXT_PUBLIC_VENDOR_URL: vendorUrl,
      REVALIDATE_SECRET: "supersecret",
    },
    stdio: ["ignore", "inherit", "inherit"],
  })

  await waitForServer(url, 120_000)

  return {
    url,
    port,
    close: async () => {
      await killProcessTree(child)
    },
  }
}
