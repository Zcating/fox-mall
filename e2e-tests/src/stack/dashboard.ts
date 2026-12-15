import { killProcessTree, spawnProcess } from "./process"

export interface DashboardHandle {
  url: string
  port: number
  close: () => Promise<void>
}

interface StartDashboardOptions {
  root: string
  port: number
  backendUrl: string
  vendorUrl?: string
}

async function waitForServer(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url)
      if (res.ok) {
        return
      }
    } catch {
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`Dashboard did not become ready at ${url} within ${timeoutMs}ms`)
}

export async function startDashboard({
  root,
  port,
  backendUrl,
  vendorUrl,
}: StartDashboardOptions): Promise<DashboardHandle> {
  const child = spawnProcess(
    "bun",
    ["run", "dev", "--", "--port", String(port), "--strictPort"],
    {
      cwd: root,
      env: {
        ...process.env,
        VITE_MERCUR_BACKEND_URL: backendUrl,
        ...(vendorUrl ? { VITE_MERCUR_VENDOR_URL: vendorUrl } : {}),
      },
      stdio: ["ignore", "inherit", "inherit"],
    }
  )

  const url = `http://localhost:${port}`
  await waitForServer(url, 120_000)

  return {
    url,
    port,
    close: async () => {
      await killProcessTree(child)
    },
  }
}
