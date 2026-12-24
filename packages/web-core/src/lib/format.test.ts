import { expect, test } from "bun:test"
import { bytesToCents, formatBps, formatCents, formatDate, formatDateTime } from "./format"

test("formatCents renders integer minor units", () => {
  expect(formatCents(0)).toBe("¥0.00")
  expect(formatCents(19900)).toBe("¥199.00")
  expect(formatCents(123456789)).toBe("¥1,234,567.89")
  expect(formatCents(-505)).toBe("-¥5.05")
  expect(formatCents(1200, "usd")).toBe("USD 12.00")
})

test("bytesToCents parses yuan input strictly", () => {
  expect(bytesToCents("199")).toBe(19900)
  expect(bytesToCents("19.9")).toBe(1990)
  expect(bytesToCents("19.99")).toBe(1999)
  expect(bytesToCents("0")).toBe(0)
  expect(bytesToCents("1.999")).toBeUndefined()
  expect(bytesToCents("-5")).toBeUndefined()
  expect(bytesToCents("abc")).toBeUndefined()
})

test("formatBps renders basis points as percent", () => {
  expect(formatBps(500)).toBe("5.00%")
  expect(formatBps(1250)).toBe("12.50%")
})

test("date formatters use UTC", () => {
  expect(formatDate(Date.UTC(2026, 11, 24, 23, 59))).toBe("2026-12-24")
  expect(formatDateTime(Date.UTC(2026, 0, 2, 3, 4))).toBe("2026-01-02 03:04")
})
