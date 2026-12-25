import { expect, test } from "@playwright/test"
import type { PhaseContext } from "../context"
import {
  businessDateOf,
  expectRecord,
  fieldNumber,
  fieldRecord,
  fieldString,
  loginApi,
  platformAdminCredentials,
  recordsOf,
  urls
} from "../helpers"

interface LedgerTxn {
  readonly id: string
  readonly kind: string
  readonly amountCents: number
}

interface LedgerEntryRecord {
  readonly transactionId: string
  readonly account: string
  readonly direction: string
  readonly amountCents: number
}

interface AccountTotals {
  user_payment: number
  platform_commission: number
  merchant_receivable: number
  merchant_balance: number
  merchant_payout: number
  refund: number
}

interface Balance {
  readonly receivableCents: number
  readonly balanceCents: number
  readonly pendingSettlementCents: number
  readonly pendingWithdrawalCents: number
  readonly availableCents: number
}

const parseLedgerTransactions = (
  bundle: Record<string, unknown>,
  label: string
): ReadonlyArray<LedgerTxn> =>
  recordsOf(bundle, "ledgerTransactions", label).map((record, index) => {
    const itemLabel = `${label}.ledgerTransactions[${index}]`
    return {
      id: fieldString(record, "id", itemLabel),
      kind: fieldString(record, "kind", itemLabel),
      amountCents: fieldNumber(record, "amountCents", itemLabel)
    }
  })

const parseLedgerEntries = (
  bundle: Record<string, unknown>,
  label: string
): ReadonlyArray<LedgerEntryRecord> =>
  recordsOf(bundle, "ledgerEntries", label).map((record, index) => {
    const itemLabel = `${label}.ledgerEntries[${index}]`
    return {
      transactionId: fieldString(record, "transactionId", itemLabel),
      account: fieldString(record, "account", itemLabel),
      direction: fieldString(record, "direction", itemLabel),
      amountCents: fieldNumber(record, "amountCents", itemLabel)
    }
  })

const assertLedgerInvariants = (
  transactions: ReadonlyArray<LedgerTxn>,
  entries: ReadonlyArray<LedgerEntryRecord>,
  label: string
): AccountTotals => {
  for (const transaction of transactions) {
    const txnEntries = entries.filter((entry) => entry.transactionId === transaction.id)
    expect(
      txnEntries.length,
      `${label}: transaction ${transaction.id} entry count`
    ).toBeGreaterThanOrEqual(2)
    const debit = txnEntries
      .filter((entry) => entry.direction === "debit")
      .reduce((total, entry) => total + entry.amountCents, 0)
    const credit = txnEntries
      .filter((entry) => entry.direction === "credit")
      .reduce((total, entry) => total + entry.amountCents, 0)
    expect(debit, `${label}: transaction ${transaction.id} debit equals credit`).toBe(credit)
    expect(debit, `${label}: transaction ${transaction.id} balanced with amount`).toBe(
      transaction.amountCents
    )
  }
  const totals: AccountTotals = {
    user_payment: 0,
    platform_commission: 0,
    merchant_receivable: 0,
    merchant_balance: 0,
    merchant_payout: 0,
    refund: 0
  }
  for (const entry of entries) {
    expect(["debit", "credit"], `${label}: entry direction`).toContain(entry.direction)
    expect(entry.amountCents, `${label}: entry amount positive`).toBeGreaterThan(0)
    const signed = entry.direction === "debit" ? entry.amountCents : -entry.amountCents
    switch (entry.account) {
      case "user_payment":
        totals.user_payment += signed
        break
      case "platform_commission":
        totals.platform_commission += signed
        break
      case "merchant_receivable":
        totals.merchant_receivable += signed
        break
      case "merchant_balance":
        totals.merchant_balance += signed
        break
      case "merchant_payout":
        totals.merchant_payout += signed
        break
      case "refund":
        totals.refund += signed
        break
      default:
        throw new Error(`${label}: unexpected ledger account ${entry.account}`)
    }
  }
  expect(totals.user_payment, `${label}: user_payment not credit`).toBeGreaterThanOrEqual(0)
  expect(totals.refund, `${label}: refund not debit`).toBeLessThanOrEqual(0)
  expect(totals.platform_commission, `${label}: platform_commission not debit`).toBeLessThanOrEqual(0)
  expect(totals.merchant_balance, `${label}: merchant_balance not debit`).toBeLessThanOrEqual(0)
  expect(totals.merchant_payout, `${label}: merchant_payout not debit`).toBeLessThanOrEqual(0)
  const signedSum =
    totals.user_payment +
    totals.platform_commission +
    totals.merchant_receivable +
    totals.merchant_balance +
    totals.merchant_payout +
    totals.refund
  expect(signedSum, `${label}: signed sum across accounts`).toBe(0)
  return totals
}

const expectEntry = (
  entries: ReadonlyArray<LedgerEntryRecord>,
  transactionId: string,
  expected: {
    readonly account: string
    readonly direction: string
    readonly amountCents: number
  },
  label: string
): void => {
  const matches = entries.filter(
    (entry) =>
      entry.transactionId === transactionId &&
      entry.account === expected.account &&
      entry.direction === expected.direction &&
      entry.amountCents === expected.amountCents
  )
  expect(
    matches.length,
    `${label}: entry ${expected.account}/${expected.direction}/${expected.amountCents}`
  ).toBe(1)
}

const expectMatchedRun = (
  record: Record<string, unknown>,
  expectedNetCents: number,
  label: string
): { readonly id: string; readonly channel: number; readonly ledger: number; readonly orders: number } => {
  expect(fieldString(record, "status", label), `${label}: status`).toBe("matched")
  expect(fieldNumber(record, "exceptionCount", label), `${label}: exceptionCount`).toBe(0)
  const channel = fieldNumber(record, "channelNetCents", label)
  const ledger = fieldNumber(record, "ledgerNetCents", label)
  const orders = fieldNumber(record, "ordersNetCents", label)
  expect(channel, `${label}: channel net`).toBe(expectedNetCents)
  expect(ledger, `${label}: ledger net`).toBe(expectedNetCents)
  expect(orders, `${label}: orders net`).toBe(expectedNetCents)
  expect(channel, `${label}: channel equals ledger`).toBe(ledger)
  expect(ledger, `${label}: ledger equals orders`).toBe(orders)
  return { id: fieldString(record, "id", label), channel, ledger, orders }
}

const fetchBalance = async (
  ctx: PhaseContext,
  token: string,
  label: string
): Promise<Balance> => {
  const body = expectRecord(
    await ctx.api({ path: "/merchant/finance/balance", token }),
    label
  )
  return {
    receivableCents: fieldNumber(body, "receivableCents", label),
    balanceCents: fieldNumber(body, "balanceCents", label),
    pendingSettlementCents: fieldNumber(body, "pendingSettlementCents", label),
    pendingWithdrawalCents: fieldNumber(body, "pendingWithdrawalCents", label),
    availableCents: fieldNumber(body, "availableCents", label)
  }
}

const fetchPlatformExport = async (
  ctx: PhaseContext,
  platformToken: string,
  tenantId: string
): Promise<Record<string, unknown>> => {
  const to = Date.now() + 86_400_000
  const body = await ctx.api({
    path: `/platform/tenants/${tenantId}/export?from=0&to=${to}`,
    token: platformToken
  })
  return expectRecord(body, `export ${tenantId}`)
}

const fetchMerchantWithdrawals = async (
  ctx: PhaseContext,
  token: string
): Promise<ReadonlyArray<Record<string, unknown>>> => {
  const body = expectRecord(
    await ctx.api({ path: "/merchant/finance/withdrawals", token }),
    "merchant withdrawals"
  )
  return recordsOf(body, "withdrawals", "merchant withdrawals")
}

const fetchPlatformWithdrawals = async (
  ctx: PhaseContext,
  token: string
): Promise<ReadonlyArray<Record<string, unknown>>> => {
  const body = expectRecord(
    await ctx.api({ path: "/platform/finance/withdrawals", token }),
    "platform withdrawals"
  )
  return recordsOf(body, "withdrawals", "platform withdrawals")
}

const findWithdrawalById = (
  withdrawals: ReadonlyArray<Record<string, unknown>>,
  id: string,
  label: string
): Record<string, unknown> => {
  const found = withdrawals.find((withdrawal) => fieldString(withdrawal, "id", label) === id)
  if (found === undefined) throw new Error(`${label}: withdrawal ${id} not found`)
  return found
}

export const runPhase06 = async (ctx: PhaseContext): Promise<void> => {
  const { page, state } = ctx
  const merchantA = state.merchants.a
  const merchantB = state.merchants.b
  const platform = await loginApi(
    ctx.request,
    platformAdminCredentials.username,
    platformAdminCredentials.password
  )
  const platformToken = platform.token

  await test.step("operator reconciliation UI run", async () => {
    const businessDate = businessDateOf(Date.now())
    state.finance.businessDate = businessDate
    await page.goto(`${urls.operator}/reconciliation`)
    await expect(
      page.getByRole("heading", { name: "对账与导出", level: 1 })
    ).toBeVisible()
    const dateInput = page.getByTestId("reconciliation-date-input")
    await expect(dateInput).toBeVisible()
    await dateInput.fill(businessDate)
    await page.getByTestId("reconciliation-run-button").click()

    const rowA = page
      .getByTestId("reconciliation-run-row")
      .filter({ hasText: merchantA.tenantId })
    const rowB = page
      .getByTestId("reconciliation-run-row")
      .filter({ hasText: merchantB.tenantId })
    await expect(rowA).toBeVisible()
    await expect(rowA.getByTestId("reconciliation-run-status")).toContainText("已平账")
    await expect(rowB).toBeVisible()
    await expect(rowB.getByTestId("reconciliation-run-status")).toContainText("已平账")

    await rowA.getByTestId("reconciliation-run-detail-button").click()
    const detail = page.getByTestId("reconciliation-run-detail")
    await expect(detail).toBeVisible()
    await expect(detail).toContainText("已平账")
    await expect(detail).toContainText("T+1")
    await expect(detail).toContainText(/异常数\s*0/)
    await expect(detail).toContainText("无异常")
    await ctx.shot("operator-reconciliation")
    ctx.log(`reconciliation UI run for ${businessDate}`)
  })

  await test.step("reconciliation API matches three-way nets", async () => {
    const businessDate = state.finance.businessDate
    let runsRecords: ReadonlyArray<Record<string, unknown>> = []
    await expect
      .poll(
        async () => {
          const body = expectRecord(
            await ctx.api({
              path: `/platform/reconciliation/runs?date=${businessDate}`,
              token: platformToken
            }),
            "reconciliation runs"
          )
          runsRecords = recordsOf(body, "runs", "reconciliation runs")
          const countA = runsRecords.filter(
            (run) =>
              fieldString(run, "tenantId", "run") === merchantA.tenantId &&
              fieldString(run, "status", "run") === "matched"
          ).length
          const countB = runsRecords.filter(
            (run) =>
              fieldString(run, "tenantId", "run") === merchantB.tenantId &&
              fieldString(run, "status", "run") === "matched"
          ).length
          return `${countA}/${countB}`
        },
        { message: "one matched reconciliation run per merchant" }
      )
      .toBe("1/1")

    const runsA = runsRecords.filter(
      (run) => fieldString(run, "tenantId", "run") === merchantA.tenantId
    )
    const runsB = runsRecords.filter(
      (run) => fieldString(run, "tenantId", "run") === merchantB.tenantId
    )
    expect(runsA.length, "run count for merchant A").toBe(1)
    expect(runsB.length, "run count for merchant B").toBe(1)
    const runARecord = runsA[0]
    const runBRecord = runsB[0]
    if (runARecord === undefined || runBRecord === undefined) {
      throw new Error("missing reconciliation runs for merchants")
    }
    const runA = expectMatchedRun(runARecord, 19400, "run A")
    const runB = expectMatchedRun(runBRecord, 0, "run B")
    expect(fieldString(runARecord, "businessDate", "run A")).toBe(businessDate)
    expect(fieldString(runBRecord, "businessDate", "run B")).toBe(businessDate)
    state.finance.reconciliationRunA = runA.id
    state.finance.reconciliationRunB = runB.id
    ctx.persist()

    const detailBody = expectRecord(
      await ctx.api({
        path: `/platform/reconciliation/runs/${runA.id}`,
        token: platformToken
      }),
      "reconciliation detail A"
    )
    const exceptions = recordsOf(detailBody, "exceptions", "reconciliation detail A")
    expect(exceptions.length, "reconciliation exception queue A").toBe(0)
    const detailRun = fieldRecord(detailBody, "run", "reconciliation detail A")
    expect(fieldString(detailRun, "status", "reconciliation detail A.run")).toBe("matched")
    const preview = fieldRecord(detailBody, "settlement", "reconciliation detail A")
    expect(fieldString(preview, "settlementCycle", "reconciliation detail A.settlement")).toBe(
      "T+1"
    )
    ctx.log(
      `reconciliation date=${businessDate} runA=${runA.id} nets A=${runA.channel}/${runA.ledger}/${runA.orders} runB=${runB.id} nets B=${runB.channel}/${runB.ledger}/${runB.orders} exceptions=${exceptions.length}`
    )
  })

  await test.step("pending settlement generated for merchant A only", async () => {
    const pendingBody = expectRecord(
      await ctx.api({
        path: "/platform/finance/settlements?status=pending",
        token: platformToken
      }),
      "pending settlements"
    )
    const pending = recordsOf(pendingBody, "settlements", "pending settlements")
    const pendingA = pending.filter(
      (settlement) =>
        fieldString(settlement, "tenantId", "pending settlement") === merchantA.tenantId
    )
    const pendingB = pending.filter(
      (settlement) =>
        fieldString(settlement, "tenantId", "pending settlement") === merchantB.tenantId
    )
    expect(pendingA.length, "pending settlement count for merchant A").toBe(1)
    expect(pendingB.length, "pending settlement count for merchant B").toBe(0)
    const settlementRecord = pendingA[0]
    if (settlementRecord === undefined) throw new Error("pending settlement A missing")
    expect(fieldNumber(settlementRecord, "amountCents", "settlement A")).toBe(18430)
    expect(fieldString(settlementRecord, "status", "settlement A")).toBe("pending")
    expect(fieldString(settlementRecord, "businessDate", "settlement A")).toBe(
      state.finance.businessDate
    )
    expect(fieldString(settlementRecord, "reconciliationRunId", "settlement A")).toBe(
      state.finance.reconciliationRunA
    )
    state.finance.settlementA = fieldString(settlementRecord, "id", "settlement A")
    ctx.persist()

    const balanceA = await fetchBalance(ctx, merchantA.adminToken, "balance A before settlement")
    expect(balanceA, "balance A before settlement").toEqual({
      receivableCents: 18430,
      balanceCents: 0,
      pendingSettlementCents: 18430,
      pendingWithdrawalCents: 0,
      availableCents: 0
    })
    const balanceB = await fetchBalance(ctx, merchantB.adminToken, "balance B before settlement")
    expect(balanceB, "balance B before settlement").toEqual({
      receivableCents: 0,
      balanceCents: 0,
      pendingSettlementCents: 0,
      pendingWithdrawalCents: 0,
      availableCents: 0
    })
    ctx.log(
      `pending settlement A=${state.finance.settlementA} amount=18430 balanceA=${JSON.stringify(balanceA)} balanceB=${JSON.stringify(balanceB)}`
    )
  })

  await test.step("operator confirms settlement for merchant A", async () => {
    await page.goto(`${urls.operator}/settlements`)
    await expect(page.getByTestId("settlements-page")).toBeVisible()
    const settlementRow = page
      .getByTestId("settlement-row")
      .filter({ hasText: "¥184.30" })
    await expect(settlementRow).toBeVisible()
    await expect(settlementRow).toContainText("待确认")
    await ctx.shot("operator-settlements")
    await settlementRow.getByTestId("settlement-confirm-button").click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.getByTestId("settlement-confirm-submit").click()
    await expect(settlementRow).toContainText("已确认")
    await ctx.shot("operator-settlements-confirmed")
  })

  await test.step("settlement confirmation reflected in API, balance and ledger", async () => {
    const confirmedBody = expectRecord(
      await ctx.api({
        path: "/platform/finance/settlements?status=confirmed",
        token: platformToken
      }),
      "confirmed settlements"
    )
    const confirmed = recordsOf(confirmedBody, "settlements", "confirmed settlements")
    const settlementRecord = confirmed.find(
      (settlement) =>
        fieldString(settlement, "id", "confirmed settlement") === state.finance.settlementA
    )
    if (settlementRecord === undefined) {
      throw new Error("confirmed settlement A not found")
    }
    expect(fieldString(settlementRecord, "status", "confirmed settlement A")).toBe("confirmed")
    expect(fieldString(settlementRecord, "tenantId", "confirmed settlement A")).toBe(
      merchantA.tenantId
    )
    expect(typeof settlementRecord["confirmedAtMs"], "confirmed settlement A confirmedAtMs").toBe(
      "number"
    )
    const settlementTxnId = fieldString(
      settlementRecord,
      "ledgerTransactionId",
      "confirmed settlement A"
    )

    const balanceA = await fetchBalance(ctx, merchantA.adminToken, "balance A after settlement")
    expect(balanceA, "balance A after settlement").toEqual({
      receivableCents: 0,
      balanceCents: 18430,
      pendingSettlementCents: 0,
      pendingWithdrawalCents: 0,
      availableCents: 18430
    })
    state.finance.merchantABalanceAfterSettlementCents = 18430
    ctx.persist()

    const exportBody = await fetchPlatformExport(ctx, platformToken, merchantA.tenantId)
    const transactions = parseLedgerTransactions(exportBody, "export A after settlement")
    const entries = parseLedgerEntries(exportBody, "export A after settlement")
    expect(entries.length, "export A entries after settlement").toBe(5)
    const settlementTxns = transactions.filter((txn) => txn.kind === "settlement")
    expect(settlementTxns.length, "settlement transaction count").toBe(1)
    const settlementTxn = settlementTxns[0]
    if (settlementTxn === undefined) throw new Error("settlement transaction missing")
    expect(settlementTxn.id, "settlement transaction id").toBe(settlementTxnId)
    expectEntry(
      entries,
      settlementTxn.id,
      { account: "merchant_receivable", direction: "debit", amountCents: 18430 },
      "settlement transaction"
    )
    expectEntry(
      entries,
      settlementTxn.id,
      { account: "merchant_balance", direction: "credit", amountCents: 18430 },
      "settlement transaction"
    )
    const totals = assertLedgerInvariants(transactions, entries, "export A after settlement")
    expect(totals.user_payment, "A user_payment").toBe(19400)
    expect(totals.platform_commission, "A platform_commission").toBe(-970)
    expect(totals.merchant_receivable, "A merchant_receivable").toBe(0)
    expect(totals.merchant_balance, "A merchant_balance").toBe(-18430)
    expect(totals.merchant_payout, "A merchant_payout").toBe(0)
    expect(totals.refund, "A refund").toBe(0)
    ctx.log(
      `settlement confirmed txn=${settlementTxn.id} balanceAfterSettlement=18430 ledger txns=${transactions.length} entries=${entries.length} totals=${JSON.stringify(totals)}`
    )
  })

  await test.step("merchant A finance page shows balance and confirmed settlement", async () => {
    await page.goto(`${urls.tenant}/login`)
    await page.evaluate(() => window.localStorage.clear())
    await ctx.loginUi(urls.tenant, merchantA.adminEmail, merchantA.adminPassword)
    await expect(page).toHaveURL(/\/dashboard$/)
    expect(new URL(page.url()).origin, "tenant origin after login").toBe(urls.tenant)
    await page.goto(`${urls.tenant}/finance`)
    await expect(page.getByTestId("finance-page")).toBeVisible()
    await page.getByTestId("finance-tab-funds").click()
    await expect(page.getByTestId("finance-balance-available")).toContainText("¥184.30")
    const settlementRow = page
      .getByTestId("settlement-row")
      .filter({ hasText: "¥184.30" })
    await expect(settlementRow).toBeVisible()
    await expect(settlementRow).toContainText("已确认")
    await ctx.shot("tenant-finance")
  })

  await test.step("merchant A requests withdrawals via UI", async () => {
    const amountInput = page.getByTestId("withdraw-amount-input")
    const submitButton = page.getByTestId("withdraw-submit-button")
    const successAlert = page.getByTestId("withdraw-success")
    const withdrawalRows = page.getByTestId("withdrawal-row")

    await amountInput.fill("100")
    await submitButton.click()
    await expect(successAlert).toBeVisible()
    await expect(withdrawalRows).toHaveCount(1)

    let paidRecord: Record<string, unknown> | undefined
    await expect
      .poll(
        async () => {
          const withdrawals = await fetchMerchantWithdrawals(ctx, merchantA.adminToken)
          const matches = withdrawals.filter(
            (withdrawal) =>
              fieldString(withdrawal, "status", "merchant withdrawal") === "requested" &&
              fieldNumber(withdrawal, "amountCents", "merchant withdrawal") === 10000
          )
          paidRecord = matches[0]
          return matches.length
        },
        { message: "requested withdrawal of 100.00 yuan" }
      )
      .toBe(1)
    if (paidRecord === undefined) throw new Error("withdrawal paid record missing")
    state.finance.withdrawalPaid = fieldString(paidRecord, "id", "withdrawal paid")
    state.finance.withdrawalPaidCents = 10000
    let balanceA = await fetchBalance(ctx, merchantA.adminToken, "balance A after first request")
    expect(balanceA, "balance A after first request").toEqual({
      receivableCents: 0,
      balanceCents: 18430,
      pendingSettlementCents: 0,
      pendingWithdrawalCents: 10000,
      availableCents: 8430
    })
    ctx.persist()

    await amountInput.fill("50")
    await submitButton.click()
    await expect(withdrawalRows).toHaveCount(2)
    await expect(successAlert).toBeVisible()

    let rejectedRecord: Record<string, unknown> | undefined
    await expect
      .poll(
        async () => {
          const withdrawals = await fetchMerchantWithdrawals(ctx, merchantA.adminToken)
          const matches = withdrawals.filter(
            (withdrawal) =>
              fieldString(withdrawal, "status", "merchant withdrawal") === "requested" &&
              fieldNumber(withdrawal, "amountCents", "merchant withdrawal") === 5000
          )
          rejectedRecord = matches[0]
          return matches.length
        },
        { message: "requested withdrawal of 50.00 yuan" }
      )
      .toBe(1)
    if (rejectedRecord === undefined) throw new Error("withdrawal rejected record missing")
    state.finance.withdrawalRejected = fieldString(rejectedRecord, "id", "withdrawal rejected")
    state.finance.withdrawalRejectedCents = 5000
    balanceA = await fetchBalance(ctx, merchantA.adminToken, "balance A after second request")
    expect(balanceA, "balance A after second request").toEqual({
      receivableCents: 0,
      balanceCents: 18430,
      pendingSettlementCents: 0,
      pendingWithdrawalCents: 15000,
      availableCents: 3430
    })
    ctx.persist()
    await ctx.shot("tenant-finance-withdrawals")
    ctx.log(
      `withdrawals requested paid=${state.finance.withdrawalPaid} (10000) rejected=${state.finance.withdrawalRejected} (5000) balanceA=${JSON.stringify(balanceA)}`
    )
  })

  await test.step("operator approves 100.00 yuan withdrawal", async () => {
    await page.goto(`${urls.operator}/withdrawals`)
    await expect(page.getByTestId("withdrawals-page")).toBeVisible()
    const approveRow = page
      .getByTestId("withdrawal-row")
      .filter({ hasText: "¥100.00" })
    await expect(approveRow).toBeVisible()
    await expect(approveRow).toContainText("处理中")
    await ctx.shot("operator-withdrawals")
    await approveRow.getByTestId("withdrawal-approve-button").click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.getByTestId("withdrawal-note-input").fill("已通过 mock 打款，请查收。")
    await page.getByTestId("withdrawal-decision-submit").click()
    await expect(approveRow).toContainText("已打款")
    await ctx.shot("operator-withdrawals-paid")
  })

  await test.step("withdrawal payout reflected in API, balance and ledger", async () => {
    const withdrawals = await fetchPlatformWithdrawals(ctx, platformToken)
    const paidRecord = findWithdrawalById(
      withdrawals,
      state.finance.withdrawalPaid,
      "platform withdrawal paid"
    )
    expect(fieldString(paidRecord, "status", "withdrawal paid")).toBe("paid")
    expect(fieldString(paidRecord, "payoutRef", "withdrawal paid")).toBe(
      `MOCK-PAYOUT-${state.finance.withdrawalPaid}`
    )
    expect(fieldString(paidRecord, "decisionNote", "withdrawal paid")).toBe(
      "已通过 mock 打款，请查收。"
    )
    const withdrawalTxnId = fieldString(paidRecord, "ledgerTransactionId", "withdrawal paid")

    const balanceA = await fetchBalance(ctx, merchantA.adminToken, "balance A after payout")
    expect(balanceA, "balance A after payout").toEqual({
      receivableCents: 0,
      balanceCents: 8430,
      pendingSettlementCents: 0,
      pendingWithdrawalCents: 5000,
      availableCents: 3430
    })
    state.finance.merchantABalanceAfterPayoutCents = 8430
    ctx.persist()

    const exportBody = await fetchPlatformExport(ctx, platformToken, merchantA.tenantId)
    const transactions = parseLedgerTransactions(exportBody, "export A after payout")
    const entries = parseLedgerEntries(exportBody, "export A after payout")
    expect(entries.length, "export A entries after payout").toBe(7)
    const withdrawalTxns = transactions.filter((txn) => txn.kind === "withdrawal")
    expect(withdrawalTxns.length, "withdrawal transaction count").toBe(1)
    const withdrawalTxn = withdrawalTxns[0]
    if (withdrawalTxn === undefined) throw new Error("withdrawal transaction missing")
    expect(withdrawalTxn.id, "withdrawal transaction id").toBe(withdrawalTxnId)
    expectEntry(
      entries,
      withdrawalTxn.id,
      { account: "merchant_balance", direction: "debit", amountCents: 10000 },
      "withdrawal transaction"
    )
    expectEntry(
      entries,
      withdrawalTxn.id,
      { account: "merchant_payout", direction: "credit", amountCents: 10000 },
      "withdrawal transaction"
    )
    const totals = assertLedgerInvariants(transactions, entries, "export A after payout")
    expect(totals.user_payment, "A user_payment after payout").toBe(19400)
    expect(totals.platform_commission, "A platform_commission after payout").toBe(-970)
    expect(totals.merchant_receivable, "A merchant_receivable after payout").toBe(0)
    expect(totals.merchant_balance, "A merchant_balance after payout").toBe(-8430)
    expect(totals.merchant_payout, "A merchant_payout after payout").toBe(-10000)
    expect(totals.refund, "A refund after payout").toBe(0)
    ctx.log(
      `withdrawal paid=${state.finance.withdrawalPaid} payoutRef=MOCK-PAYOUT-${state.finance.withdrawalPaid} txn=${withdrawalTxn.id} balanceAfterPayout=8430 ledger txns=${transactions.length} entries=${entries.length} totals=${JSON.stringify(totals)}`
    )
  })

  await test.step("operator rejects 50.00 yuan withdrawal", async () => {
    const rejectRow = page
      .getByTestId("withdrawal-row")
      .filter({ hasText: "¥50.00" })
    await expect(rejectRow).toBeVisible()
    await expect(rejectRow).toContainText("处理中")
    await rejectRow.getByTestId("withdrawal-reject-button").click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await page
      .getByTestId("withdrawal-note-input")
      .fill("收款账户信息待核实，请补充后重新申请。")
    await page.getByTestId("withdrawal-decision-submit").click()
    await expect(rejectRow).toContainText("已拒绝")
    await ctx.shot("operator-withdrawals-rejected")
  })

  await test.step("withdrawal rejection leaves no ledger impact and balances unchanged", async () => {
    const withdrawals = await fetchPlatformWithdrawals(ctx, platformToken)
    const rejectedRecord = findWithdrawalById(
      withdrawals,
      state.finance.withdrawalRejected,
      "platform withdrawal rejected"
    )
    expect(fieldString(rejectedRecord, "status", "withdrawal rejected")).toBe("rejected")
    expect(fieldString(rejectedRecord, "decisionNote", "withdrawal rejected")).toBe(
      "收款账户信息待核实，请补充后重新申请。"
    )
    expect(rejectedRecord["payoutRef"], "withdrawal rejected payoutRef").toBeNull()
    expect(rejectedRecord["ledgerTransactionId"], "withdrawal rejected ledgerTransactionId").toBeNull()

    const balanceA = await fetchBalance(ctx, merchantA.adminToken, "balance A after rejection")
    expect(balanceA, "balance A after rejection").toEqual({
      receivableCents: 0,
      balanceCents: 8430,
      pendingSettlementCents: 0,
      pendingWithdrawalCents: 0,
      availableCents: 8430
    })
    const balanceB = await fetchBalance(ctx, merchantB.adminToken, "balance B after rejection")
    expect(balanceB, "balance B after rejection").toEqual({
      receivableCents: 0,
      balanceCents: 0,
      pendingSettlementCents: 0,
      pendingWithdrawalCents: 0,
      availableCents: 0
    })

    const exportBody = await fetchPlatformExport(ctx, platformToken, merchantA.tenantId)
    const transactions = parseLedgerTransactions(exportBody, "export A after rejection")
    const entries = parseLedgerEntries(exportBody, "export A after rejection")
    expect(entries.length, "export A entries after rejection").toBe(7)
    const withdrawalTxns = transactions.filter((txn) => txn.kind === "withdrawal")
    expect(withdrawalTxns.length, "withdrawal transaction count after rejection").toBe(1)
    expect(
      entries.some((entry) => entry.transactionId === state.finance.withdrawalRejected),
      "rejected withdrawal has no ledger entries"
    ).toBe(false)
    const totals = assertLedgerInvariants(transactions, entries, "export A after rejection")
    expect(totals.merchant_balance, "A merchant_balance after rejection").toBe(-8430)
    expect(totals.merchant_payout, "A merchant_payout after rejection").toBe(-10000)
    expect(totals.refund, "A refund after rejection").toBe(0)
    ctx.log(
      `withdrawal rejected=${state.finance.withdrawalRejected} balanceAfterReject=${JSON.stringify(balanceA)} balanceB=${JSON.stringify(balanceB)} ledger txns=${transactions.length} entries=${entries.length} totals=${JSON.stringify(totals)}`
    )
    ctx.persist()
  })
}
