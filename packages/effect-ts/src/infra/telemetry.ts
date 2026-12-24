import { FetchHttpClient } from "effect/http"
import { Layer, Logger } from "effect"
import { OtlpSerialization, OtlpTracer } from "effect/observability"
import type { AppConfigService } from "../config/AppConfig.ts"

export const JsonLogsLive = Logger.layer([Logger.withConsoleLog(Logger.formatJson)])

export const makeTelemetryLive = (
  config: AppConfigService
): Layer.Layer<never> => {
  const logs = config.logFormat === "json"
    ? JsonLogsLive
    : Logger.layer([Logger.consolePretty()])
  if (config.otelEndpoint === undefined) {
    return logs
  }
  const tracing = OtlpTracer.layer({
    url: config.otelEndpoint,
    resource: {
      serviceName: "fox-mall",
      serviceVersion: "1.0.0",
      attributes: { "deployment.environment": "local" }
    },
    exportInterval: "1 second"
  }).pipe(
    Layer.provide(OtlpSerialization.layerJson),
    Layer.provide(FetchHttpClient.layer)
  )
  return Layer.merge(logs, tracing)
}
