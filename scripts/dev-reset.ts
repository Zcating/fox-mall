import { existsSync, rmSync } from "node:fs"
import path from "node:path"

const currentDir = (import.meta as ImportMeta & { readonly dir: string }).dir
const root = path.resolve(currentDir, "..")

const resolveDataDir = (): string => {
  const raw = process.env.PGLITE_DATA_DIR
  if (raw === undefined || raw.trim() === "") {
    return path.join(root, ".data", "pglite")
  }
  return path.isAbsolute(raw) ? raw : path.resolve(root, raw)
}

const dataDir = resolveDataDir()

if (existsSync(dataDir)) {
  rmSync(dataDir, { recursive: true, force: true })
  console.log(`已删除 ${dataDir}`)
  console.log("下次运行 bun run dev 会重新迁移并 seed（请先确认没有正在运行的 dev 栈占用该目录）")
} else {
  console.log(`数据目录不存在，无需删除: ${dataDir}`)
}
