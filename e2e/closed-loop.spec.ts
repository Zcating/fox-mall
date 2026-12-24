import fs from "node:fs"
import path from "node:path"
import { expect, test } from "@playwright/test"
import { createPhaseContext } from "./context"
import { ensureDir, evidenceDir } from "./helpers"
import { createState } from "./state"
import { runPhase01 } from "./phases/01-onboarding"
import { runPhase02 } from "./phases/02-platform-config"
import { runPhase03 } from "./phases/03-merchant-listing"
import { runPhase04 } from "./phases/04-storefront-shopping"
import { runPhase05 } from "./phases/05-fulfillment-after-sales"
import { runPhase06 } from "./phases/06-finance"
import { runPhase07 } from "./phases/07-wrapup"

const makeSuffix = (): string =>
  `${Date.now().toString(36)}${Math.floor(Math.random() * 46656)
    .toString(36)
    .padStart(3, "0")}`

test("完整闭环黑盒：入驻审核 → 平台配置 → 商户上架 → 跨商户拆单支付 → 履约评价售后 → 资金结算提现 → 运营收尾", async ({
  page,
  request
}, testInfo) => {
  ensureDir(path.join(evidenceDir, "screenshots"))
  fs.writeFileSync(path.join(evidenceDir, "run-events.log"), "")

  const pageErrors: Array<string> = []
  page.on("pageerror", (error) => {
    pageErrors.push(error.message)
  })

  const state = createState(makeSuffix())
  const ctx = createPhaseContext(page, request, testInfo, state)
  ctx.log(`run started suffix=${state.suffix}`)
  ctx.persist()

  await runPhase01(ctx)
  await runPhase02(ctx)
  await runPhase03(ctx)
  await runPhase04(ctx)
  await runPhase05(ctx)
  await runPhase06(ctx)
  await runPhase07(ctx)

  ctx.log(`run finished suffix=${state.suffix}`)
  ctx.persist()

  expect(pageErrors, `页面运行时错误: ${pageErrors.join(" | ")}`).toEqual([])
})
