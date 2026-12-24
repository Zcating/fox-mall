import { formatDateTime } from "@fox-mall/web-core"

export const toTimestampMs = (value: number | string): number =>
  typeof value === "number" ? value : Number.NaN

export const formatTimestamp = (value: number | string): string => formatDateTime(toTimestampMs(value))
