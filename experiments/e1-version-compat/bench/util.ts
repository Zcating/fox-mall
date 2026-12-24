import { connect, createServer } from "node:net"

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const server = createServer()
    server.once("error", reject)
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()
      if (address === null || typeof address === "string") {
        server.close()
        reject(new Error("no port"))
        return
      }
      const port = address.port
      server.close(() => resolve(port))
    })
  })
}

export async function waitForPort(port: number, timeoutMs: number): Promise<number> {
  const started = performance.now()
  const deadline = started + timeoutMs
  while (performance.now() < deadline) {
    const ok = await new Promise<boolean>((resolve) => {
      const socket = connect({ host: "127.0.0.1", port })
      const done = (value: boolean) => {
        socket.removeAllListeners()
        socket.destroy()
        resolve(value)
      }
      socket.setTimeout(250, () => done(false))
      socket.once("connect", () => done(true))
      socket.once("error", () => done(false))
    })
    if (ok) return performance.now() - started
    await sleep(25)
  }
  throw new Error(`port ${port} not ready after ${timeoutMs}ms`)
}

export function percentile(sorted: ReadonlyArray<number>, p: number): number {
  if (sorted.length === 0) return NaN
  const rank = Math.ceil((p / 100) * sorted.length)
  const index = Math.min(sorted.length - 1, Math.max(0, rank - 1))
  return sorted[index] ?? NaN
}

export function summarize(latencies: ReadonlyArray<number>) {
  const sorted = [...latencies].sort((a, b) => a - b)
  const sum = sorted.reduce((acc, value) => acc + value, 0)
  return {
    samples: sorted.length,
    minMs: Number((sorted[0] ?? NaN).toFixed(3)),
    p50Ms: Number(percentile(sorted, 50).toFixed(3)),
    p95Ms: Number(percentile(sorted, 95).toFixed(3)),
    p99Ms: Number(percentile(sorted, 99).toFixed(3)),
    maxMs: Number((sorted[sorted.length - 1] ?? NaN).toFixed(3)),
    meanMs: Number((sum / sorted.length).toFixed(3))
  }
}
