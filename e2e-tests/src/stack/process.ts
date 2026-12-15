import { spawn, type ChildProcess, type SpawnOptions } from "child_process"

export function spawnProcess(
  command: string,
  args: string[],
  options: SpawnOptions = {}
): ChildProcess {
  return spawn(command, args, {
    ...options,
    detached: process.platform !== "win32",
  })
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve(true)
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      child.off("exit", onExit)
      resolve(false)
    }, timeoutMs)
    const onExit = () => {
      clearTimeout(timer)
      resolve(true)
    }
    child.once("exit", onExit)
  })
}

export async function killProcessTree(child: ChildProcess): Promise<void> {
  const pid = child.pid
  if (!pid) {
    return
  }

  if (process.platform === "win32") {
    await new Promise<void>((resolve) => {
      const killer = spawn("taskkill", ["/pid", String(pid), "/T", "/F"], {
        stdio: "ignore",
      })
      killer.once("exit", () => resolve())
      killer.once("error", () => resolve())
    })
    await waitForExit(child, 5_000)
    return
  }

  try {
    process.kill(-pid, "SIGTERM")
  } catch {
    child.kill("SIGTERM")
  }
  const exited = await waitForExit(child, 5_000)
  if (!exited) {
    try {
      process.kill(-pid, "SIGKILL")
    } catch {
      child.kill("SIGKILL")
    }
  }
}
