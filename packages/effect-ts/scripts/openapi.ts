import { OpenApi } from "effect/http-api"
import { Api } from "../src/transport/http/Api.ts"

const spec = OpenApi.fromApi(Api, {})
const outUrl = new URL("../../../docs/openapi.json", import.meta.url)
await Bun.write(outUrl, `${JSON.stringify(spec, null, 2)}\n`)
const paths = Object.keys(spec.paths).length
console.log(`wrote docs/openapi.json (${paths} paths, openapi ${spec.openapi})`)
