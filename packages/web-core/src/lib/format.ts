const pad2 = (value: number): string => String(value).padStart(2, "0")

export const formatCents = (cents: number, currency = "CNY"): string => {
  const safe = Number.isFinite(cents) ? Math.trunc(cents) : 0
  const sign = safe < 0 ? "-" : ""
  const abs = Math.abs(safe)
  const yuan = Math.floor(abs / 100)
  const fen = abs % 100
  const grouped = String(yuan).replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  const prefix = currency.toUpperCase() === "CNY" ? "¥" : `${currency.toUpperCase()} `
  return `${sign}${prefix}${grouped}.${pad2(fen)}`
}

export const formatDateTime = (ms: number): string => {
  if (!Number.isFinite(ms)) return "-"
  const date = new Date(ms)
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())} ${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}`
}

export const formatDate = (ms: number): string => {
  if (!Number.isFinite(ms)) return "-"
  const date = new Date(ms)
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`
}

export const formatBps = (bps: number): string => `${(bps / 100).toFixed(2)}%`

export const bytesToCents = (yuanText: string): number | undefined => {
  const trimmed = yuanText.trim()
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return undefined
  const [yuanPart = "0", fenPart = ""] = trimmed.split(".")
  const yuan = Number(yuanPart)
  const fen = Number(fenPart.padEnd(2, "0"))
  if (!Number.isSafeInteger(yuan) || !Number.isSafeInteger(fen)) return undefined
  return yuan * 100 + fen
}

export const todayUtcDate = (nowMs: number = Date.now()): string => formatDate(nowMs)

export const makeIdempotencyKey = (prefix: string): string => {
  const random = Math.random().toString(36).slice(2, 10)
  return `${prefix}-${Date.now().toString(36)}-${random}`
}
