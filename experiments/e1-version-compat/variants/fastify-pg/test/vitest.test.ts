import { Pool } from "pg"
import { afterAll, describe, expect, it } from "vitest"
import { buildApp } from "../src/app.ts"

const pool = new Pool({ connectionString: "postgres://unused:unused@127.0.0.1:1/unused" })

afterAll(async () => {
  await pool.end()
})

describe("fastify-pg", () => {
  it("serves an OpenAPI document", async () => {
    const app = await buildApp(pool)
    const response = await app.inject({ method: "GET", url: "/openapi.json" })
    expect(response.statusCode).toBe(200)
    const doc = response.json()
    expect(doc.paths["/orders"]).toBeDefined()
    await app.close()
  })

  it("rejects an invalid create-order payload with 400", async () => {
    const app = await buildApp(pool)
    const response = await app.inject({
      method: "POST",
      url: "/orders",
      payload: { tenantId: "t1", amount: 1.5, items: [] }
    })
    expect(response.statusCode).toBe(400)
    await app.close()
  })
})
