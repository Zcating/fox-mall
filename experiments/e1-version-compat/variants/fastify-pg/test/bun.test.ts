import { Pool } from "pg"
import { afterAll, describe, expect, it } from "bun:test"
import { buildApp } from "../src/app.ts"

const pool = new Pool({ connectionString: "postgres://unused:unused@127.0.0.1:1/unused" })

afterAll(async () => {
  await pool.end()
})

describe("fastify-pg (bun:test)", () => {
  it("serves an OpenAPI document", async () => {
    const app = await buildApp(pool)
    const response = await app.inject({ method: "GET", url: "/openapi.json" })
    expect(response.statusCode).toBe(200)
    expect(response.json().paths["/orders"]).toBeDefined()
    await app.close()
  })
})
