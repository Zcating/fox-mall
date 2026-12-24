import fs from "node:fs"
import path from "node:path"
import type { APIRequestContext, Page, TestInfo } from "@playwright/test"
import { apiCall, ensureDir, evidenceDir, type ApiCallOptions } from "./helpers"
import { saveState, type ClosedLoopState } from "./state"

export interface ShotOptions {
  readonly fullPage?: boolean
}

export interface PhaseContext {
  readonly page: Page
  readonly request: APIRequestContext
  readonly testInfo: TestInfo
  readonly state: ClosedLoopState
  readonly shot: (name: string, options?: ShotOptions) => Promise<void>
  readonly log: (message: string) => void
  readonly persist: () => void
  readonly api: (options: ApiCallOptions) => Promise<unknown>
  readonly loginUi: (baseUrl: string, username: string, password: string) => Promise<void>
}

export const createPhaseContext = (
  page: Page,
  request: APIRequestContext,
  testInfo: TestInfo,
  state: ClosedLoopState
): PhaseContext => {
  const screenshotsDir = path.join(evidenceDir, "screenshots")
  const eventsFile = path.join(evidenceDir, "run-events.log")
  ensureDir(screenshotsDir)

  const log = (message: string): void => {
    const line = `${new Date().toISOString()} ${message}`
    fs.appendFileSync(eventsFile, `${line}\n`)
    console.log(`[closed-loop] ${message}`)
  }

  const persist = (): void => {
    saveState(state)
  }

  const shot = async (name: string, options: ShotOptions = {}): Promise<void> => {
    state.shotSeq += 1
    const file = `${String(state.shotSeq).padStart(2, "0")}-${name}.png`
    await page.screenshot({
      path: path.join(screenshotsDir, file),
      fullPage: options.fullPage ?? false
    })
    log(`screenshot ${file}`)
    persist()
  }

  const api = (options: ApiCallOptions): Promise<unknown> => apiCall(request, options)

  const loginUi = async (baseUrl: string, username: string, password: string): Promise<void> => {
    await page.goto(`${baseUrl}/login`)
    await page.getByTestId("login-username-input").fill(username)
    await page.getByTestId("login-password-input").fill(password)
    await page.getByTestId("login-submit-button").click()
  }

  return { page, request, testInfo, state, shot, log, persist, api, loginUi }
}
