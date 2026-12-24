import { Pool } from "pg"
import { buildApp, initDb } from "./app.ts"

const host = process.env.HOST ?? "127.0.0.1"
const port = Number(process.env.PORT ?? 3000)

const pool = new Pool({ connectionString: process.env.DATABASE_URL })
await initDb(pool)
const app = await buildApp(pool)
await app.listen({ host, port })
console.log(`fastify-pg listening on ${host}:${port}`)

const shutdown = async () => {
  await app.close()
  await pool.end()
  process.exit(0)
}
process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)
