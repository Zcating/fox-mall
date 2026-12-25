const pad2 = (value: number): string => String(value).padStart(2, "0")

export const formatLocalDate = (ms: number | null | undefined): string => {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "-"
  const date = new Date(ms)
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export const formatLocalDateTime = (ms: number | null | undefined): string => {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "-"
  const date = new Date(ms)
  return `${formatLocalDate(ms)} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export const formatLocalTime = (ms: number | null | undefined): string => {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "-"
  const date = new Date(ms)
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export const formatMonthDay = (ms: number | null | undefined): string => {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "-"
  const date = new Date(ms)
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export const todayLocalDate = (): string => formatLocalDate(Date.now())

export const localDateToMs = (value: string): number | undefined => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (match === null) return undefined
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const ms = new Date(year, month - 1, day).getTime()
  return Number.isFinite(ms) ? ms : undefined
}

export const yuanToCents = (value: string): number | undefined => {
  const trimmed = value.trim()
  if (trimmed === "") return undefined
  const amount = Number(trimmed)
  if (!Number.isFinite(amount)) return undefined
  return Math.round(amount * 100)
}

export const centsToYuanInput = (cents: number): string => {
  if (!Number.isFinite(cents)) return ""
  const yuan = Math.trunc(cents) / 100
  return Number.isInteger(yuan) ? String(yuan) : yuan.toFixed(2)
}

export const formatPct = (value: number): string => `${value}%`

export const maskPhone = (phone: string): string => {
  if (phone.length < 7) return phone
  return `${phone.slice(0, 3)}****${phone.slice(-4)}`
}

export const initialsOf = (name: string): string => name.trim().slice(0, 1).toUpperCase() || "狐"
