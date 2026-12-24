import { formatDate, formatDateTime } from "@fox-mall/web-core"

export type EncodedMs = number | string

const toMs = (value: EncodedMs): number =>
  typeof value === "number" ? value : Number(value)

export const formatDateTimeValue = (value: EncodedMs): string => formatDateTime(toMs(value))

export const formatDateValue = (value: EncodedMs): string => formatDate(toMs(value))

export const shortId = (id: string, maxLength = 12): string =>
  id.length <= maxLength ? id : `${id.slice(0, maxLength)}…`
