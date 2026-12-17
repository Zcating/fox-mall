const { SQL } = await import("bun")

const mode = process.argv[2]
const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) {
  console.error("DATABASE_URL is required")
  process.exit(1)
}

const sql = new SQL(databaseUrl, { max: 1 })
try {
  if (mode === "key") {
    const rows = await sql`
      SELECT token FROM api_key
      WHERE type = 'publishable'
      ORDER BY created_at ASC
      LIMIT 1
    `
    const token = rows[0]?.token
    if (typeof token !== "string" || token.length === 0) {
      console.error("No publishable API key found")
      process.exit(1)
    }
    process.stdout.write(token)
  } else if (mode === "seeded") {
    const rows = await sql`
      SELECT
        (SELECT count(*) FROM store) > 0 AS has_store,
        (SELECT count(*) FROM product) > 0 AS has_product,
        (SELECT count(*) FROM api_key WHERE type = 'publishable') > 0 AS has_api_key
    `
    const row = rows[0]
    process.stdout.write(row?.has_store && row?.has_product && row?.has_api_key ? "1" : "0")
  } else {
    console.error(`Unknown mode: ${mode}`)
    process.exit(1)
  }
} finally {
  await sql.close().catch(() => undefined)
}
