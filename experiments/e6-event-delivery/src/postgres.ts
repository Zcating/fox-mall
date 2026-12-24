import { GenericContainer, Wait, type StartedTestContainer } from "testcontainers"
import { POSTGRES_DB, POSTGRES_IMAGE, POSTGRES_PASSWORD, POSTGRES_USER } from "./config.ts"

const startOnce = (): Promise<StartedTestContainer> =>
  new GenericContainer(POSTGRES_IMAGE)
    .withEnvironment({
      POSTGRES_USER,
      POSTGRES_PASSWORD,
      POSTGRES_DB
    })
    .withExposedPorts(5432)
    .withWaitStrategy(
      Wait.forAll([
        Wait.forListeningPorts(),
        Wait.forLogMessage("database system is ready to accept connections", 2)
      ])
    )
    .withStartupTimeout(90000)
    .start()

export const startPostgresContainer = async (maxAttempts = 3): Promise<StartedTestContainer> => {
  let lastError: unknown
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await startOnce()
    } catch (error) {
      lastError = error
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 1500))
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

export const postgresUrl = (container: StartedTestContainer): string =>
  `postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@127.0.0.1:${container.getMappedPort(5432)}/${POSTGRES_DB}`
