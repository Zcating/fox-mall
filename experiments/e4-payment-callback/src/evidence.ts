import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import os from "node:os"
import process from "node:process"
import {
  COMMISSION_BPS,
  ORDER_AMOUNT_MINOR,
  START_TIME,
  runBadSignatureScenario,
  runDuplicateScenario,
  runOutOfOrderScenario,
  runProviderOutageScenario
} from "./scenarios.ts"

const commandOutput = (command: string, args: ReadonlyArray<string>): string | null => {
  try {
    return execFileSync(command, [...args], { encoding: "utf8" }).trim()
  } catch {
    return null
  }
}

const runScenario = <A, E>(effect: Effect.Effect<A, E>) =>
  Effect.runPromise(effect.pipe(Effect.provide(TestClock.layer())))

const main = async () => {
  const duplicate = await runScenario(runDuplicateScenario(100))
  const outOfOrder = await runScenario(runOutOfOrderScenario())
  const badSignature = await runScenario(runBadSignatureScenario(5))
  const providerOutage = await runScenario(runProviderOutageScenario(30))

  const cpus = os.cpus()
  const report = {
    meta: {
      experiment: "E4 支付回调",
      runDate: new Date().toISOString(),
      startTimeMs: START_TIME,
      orderAmountMinor: ORDER_AMOUNT_MINOR,
      commissionBps: COMMISSION_BPS,
      environment: {
        os: `${os.type()} ${os.release()} (${os.platform()}/${os.arch()})`,
        osVersion: commandOutput("cmd", ["/c", "ver"]) ?? null,
        cpu: cpus[0]?.model ?? "unknown",
        cpuCores: cpus.length,
        totalMemoryBytes: os.totalmem(),
        bun: process.versions["bun"] ?? null,
        node: commandOutput("node", ["--version"]),
        bunEmbeddedNode: process.version,
        docker: commandOutput("docker", ["--version"]),
        git: commandOutput("git", ["--version"])
      },
      method: {
        persistence: "PGlite (@effect/sql-pglite 4.2.2, in-memory per scenario)",
        clock: "Effect Clock + effect/testing TestClock (TestClock.setTime / adjust)",
        duplicateConcurrency: "100 identical captured callbacks via Effect.all concurrency=100",
        providerOutage: "TestClock.adjust 1+2+4+8+15 minutes = 30 minutes, relay tick after each advance"
      }
    },
    scenarios: {
      duplicate100: duplicate,
      outOfOrder,
      badSignature,
      providerOutage
    }
  }

  const json = JSON.stringify(report, null, 2)
  const outPath = process.argv[2]
  if (outPath !== undefined) {
    if (!existsSync(dirname(outPath))) {
      mkdirSync(dirname(outPath), { recursive: true })
    }
    writeFileSync(outPath, `${json}\n`, "utf8")
  }
  console.log(
    JSON.stringify(
      {
        duplicate100: {
          runs: duplicate.runs,
          outcomeCounts: duplicate.outcomeCounts,
          shipments: duplicate.shipmentsCount,
          ledgerTransactions: duplicate.ledgerTransactionCount,
          ledgerEntries: duplicate.ledgerEntryCount,
          debitTotal: duplicate.ledgerDebitTotal,
          creditTotal: duplicate.ledgerCreditTotal,
          balanced: duplicate.ledgerBalanced,
          finalState: duplicate.paymentState
        },
        outOfOrder: {
          arrivalOutcomes: outOfOrder.arrivals.map((arrival) => `${arrival.step}:${arrival.outcome}:${arrival.paymentState}`),
          finalState: outOfOrder.finalState,
          stateTrail: outOfOrder.stateTrail,
          ledgerTransactions: outOfOrder.ledgerTransactionCount,
          ledgerBalanced: outOfOrder.ledgerBalanced,
          shipments: outOfOrder.shipmentsCount
        },
        badSignature: {
          totalAttempts: badSignature.totalAttempts,
          rejectedCount: badSignature.rejectedCount,
          errorCounts: badSignature.errorCounts,
          stateChanged: badSignature.stateChanged,
          sideEffectDelta: badSignature.sideEffectDelta,
          totalSideEffectsAfter: badSignature.totalSideEffectsAfter
        },
        providerOutage: {
          outageMinutes: providerOutage.outageMinutes,
          outageStartMs: providerOutage.outageStartMs,
          outageEndMs: providerOutage.outageEndMs,
          tickAttempts: providerOutage.ticks.map((tick) => ({
            label: tick.label,
            nowMs: tick.nowMs,
            failed: tick.failedCount,
            delivered: tick.deliveredCount
          })),
          finalDeliveredAtMs: providerOutage.final.outbox[0]?.deliveredAt ?? null,
          elapsedToDeliveredMs: providerOutage.final.elapsedMs,
          deliveryAttempts: providerOutage.final.deliveryAttemptCount,
          shipments: providerOutage.final.shipmentsCount,
          ledgerTransactions: providerOutage.final.ledgerTransactionCount,
          ledgerBalanced: providerOutage.final.ledgerBalanced,
          providerStatsAfterDelivery: providerOutage.providerStatsAfterDelivery,
          redelivery: providerOutage.redelivery
        }
      },
      null,
      2
    )
  )
  if (outPath !== undefined) {
    console.log(`\nEvidence JSON written: ${outPath}`)
  }
}

await main()
