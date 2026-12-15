import type { Response } from "@playwright/test"

export const isServerFnPost = (response: Response) =>
  response.request().method() === "POST" && response.url().includes("/_serverFn/")
