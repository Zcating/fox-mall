import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { AuthService } from "../../../application/identity.ts"
import { MerchantOpsCoreService } from "../../../application/merchantOps.ts"
import type { AppError } from "../../../domain/errors.ts"
import type { RequestContext } from "../../../domain/identity.ts"
import { Api } from "../Api.ts"
import type { ApiError } from "../errors.ts"
import { annotateRequest, handleApi, readRequestMeta } from "../request.ts"

export const MerchantOpsCoreHandlers = HttpApiBuilder.group(
  Api,
  "merchantOpsCore",
  Effect.fn(function*(handlers) {
    const auth = yield* AuthService
    const core = yield* MerchantOpsCoreService

    const run = <A, E extends AppError | ApiError>(
      request: Parameters<typeof readRequestMeta>[0],
      effect: (ctx: RequestContext) => Effect.Effect<A, E>
    ) =>
      Effect.gen(function*() {
        const meta = readRequestMeta(request)
        return yield* annotateRequest(
          meta,
          undefined,
          undefined,
          handleApi(
            Effect.gen(function*() {
              const ctx = yield* auth.authenticate(meta, { homeTenantOnly: false })
              return yield* effect(ctx)
            })
          )
        )
      })

    return handlers.handleAll({
      getDashboard: ({ request }) => run(request, (ctx) => core.getDashboard(ctx)),
      toggleTodo: ({ request, params, payload }) => run(request, (ctx) => core.toggleTodo(ctx, params.id, payload)),
      getMyCenter: ({ request }) => run(request, (ctx) => core.getMyCenter(ctx)),
      updateMyProfile: ({ request, payload }) => run(request, (ctx) => core.updateMyProfile(ctx, payload)),
      createMyRequest: ({ request, payload }) => run(request, (ctx) => core.createMyRequest(ctx, payload)),
      withdrawMyRequest: ({ request, params }) => run(request, (ctx) => core.withdrawMyRequest(ctx, params.id)),
      createMyExpense: ({ request, payload }) => run(request, (ctx) => core.createMyExpense(ctx, payload)),
      getCompleteness: ({ request }) => run(request, (ctx) => core.getCompleteness(ctx)),
      remindCompleteness: ({ request, params }) => run(request, (ctx) => core.remindCompleteness(ctx, params.id)),
      getLedger: ({ request }) => run(request, (ctx) => core.getLedger(ctx)),
      createLedgerDoc: ({ request, payload }) => run(request, (ctx) => core.createLedgerDoc(ctx, payload)),
      updateLedgerDocStatus: ({ request, params, payload }) =>
        run(request, (ctx) => core.updateLedgerDocStatus(ctx, params.id, payload)),
      createLedgerPeriod: ({ request, payload }) => run(request, (ctx) => core.createLedgerPeriod(ctx, payload)),
      advanceLedgerPeriod: ({ request, params }) =>
        run(request, (ctx) => core.advanceLedgerPeriod(ctx, params.id)),
      getTemplates: ({ request }) => run(request, (ctx) => core.getTemplates(ctx)),
      createTemplate: ({ request, payload }) => run(request, (ctx) => core.createTemplate(ctx, payload)),
      updateTemplate: ({ request, params, payload }) =>
        run(request, (ctx) => core.updateTemplate(ctx, params.id, payload)),
      toggleTemplate: ({ request, params }) => run(request, (ctx) => core.toggleTemplate(ctx, params.id)),
      duplicateTemplate: ({ request, params }) => run(request, (ctx) => core.duplicateTemplate(ctx, params.id)),
      getTemplateVersions: ({ request, params }) =>
        run(request, (ctx) => core.getTemplateVersions(ctx, params.id)),
      getCollab: ({ request }) => run(request, (ctx) => core.getCollab(ctx)),
      createCollabItem: ({ request, payload }) => run(request, (ctx) => core.createCollabItem(ctx, payload)),
      advanceCollabItem: ({ request, params, payload }) =>
        run(request, (ctx) => core.advanceCollabItem(ctx, params.id, payload)),
      getChatConversations: ({ request }) => run(request, (ctx) => core.getChatConversations(ctx)),
      createChatConversation: ({ request, payload }) =>
        run(request, (ctx) => core.createChatConversation(ctx, payload)),
      getChatMessages: ({ request, params }) => run(request, (ctx) => core.getChatMessages(ctx, params.id)),
      sendChatMessage: ({ request, params, payload }) =>
        run(request, (ctx) => core.sendChatMessage(ctx, params.id, payload)),
      getOffline: ({ request }) => run(request, (ctx) => core.getOffline(ctx)),
      createOfflineRecord: ({ request, payload }) => run(request, (ctx) => core.createOfflineRecord(ctx, payload)),
      submitOfflineRecord: ({ request, params, payload }) =>
        run(request, (ctx) => core.submitOfflineRecord(ctx, params.id, payload)),
      reviewOfflineRecord: ({ request, params, payload }) =>
        run(request, (ctx) => core.reviewOfflineRecord(ctx, params.id, payload)),
      getSubaccounts: ({ request }) => run(request, (ctx) => core.getSubaccounts(ctx)),
      createSubaccount: ({ request, payload }) => run(request, (ctx) => core.createSubaccount(ctx, payload)),
      toggleSubaccount: ({ request, params }) => run(request, (ctx) => core.toggleSubaccount(ctx, params.id)),
      resetSubaccountPassword: ({ request, params }) =>
        run(request, (ctx) => core.resetSubaccountPassword(ctx, params.id)),
      exportCsv: ({ request, query }) => run(request, (ctx) => core.exportCsv(ctx, query.kind)),
      importProducts: ({ request, payload }) => run(request, (ctx) => core.importProducts(ctx, payload))
    })
  })
)
