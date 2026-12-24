import { formatCents, messageOfError } from "@fox-mall/web-core"

const CODE_MESSAGES: Readonly<Record<string, string>> = {
  refund_request_rejected: "该退款申请已被拒绝，无法再次同意。",
  refund_request_approved: "该退款申请已同意，无法再次拒绝。",
  partial_refund_disabled: "当前退款策略不支持部分退款。",
  nothing_to_refund: "该订单已无可退金额。",
  order_not_refundable: "当前订单状态不支持退款。",
  refund_reversal_invalid: "退款金额计算异常，无法完成退款。",
  product_locked: "草稿或已驳回的商品才可编辑。",
  insufficient_balance: "可提现余额不足，请调整提现金额。",
  withdrawal_rejected: "该提现已拒绝，无法打款。",
  withdrawal_paid: "该提现已打款，无法拒绝。",
  timeout_not_applicable: "当前订单状态不支持超时退款。",
  timeout_not_reached: "尚未达到超时退款时间。",
  no_payment: "该订单没有支付记录，无法退款。"
}

const EXACT_MESSAGES: Readonly<Record<string, string>> = {
  "title is required": "请填写商品名称。",
  "description is required": "请填写商品描述。",
  "idempotencyKey is required": "请求缺少幂等标识，请重试。",
  "categoryId is required": "请选择商品二级类目。",
  "categoryId must not be empty": "请选择商品二级类目。",
  "no fields to update": "没有需要更新的内容。",
  "sku code is required": "请填写 SKU 编码。",
  "sku name is required": "请填写 SKU 名称。",
  "priceCents must be a non-negative integer": "请输入有效的售价。",
  "sku code exists": "SKU 编码已存在。",
  "product has no skus": "请先为商品添加至少一个 SKU 再提交审核。",
  "warehouse code is required": "请填写仓库编码。",
  "warehouse name is required": "请填写仓库名称。",
  "quantity must be a positive integer": "请输入大于 0 的整数入库数量。",
  "displayName is required": "请填写店铺名称。",
  "amountCents must be a positive integer": "请输入有效的提现金额。",
  "persistence failure": "系统繁忙，请稍后重试。"
}

const PREFIX_MESSAGES: ReadonlyArray<{ readonly prefix: string; readonly text: string }> = [
  { prefix: "missing_permission", text: "当前账号无此操作权限（仅商户管理员可操作）。" },
  { prefix: "cross_tenant_forbidden", text: "无权访问该商户数据。" },
  { prefix: "merchant_tenant_required", text: "仅商户租户可执行该操作。" },
  { prefix: "tenant_not_active", text: "商户当前状态不可操作，请联系平台。" },
  { prefix: "idempotency key conflict", text: "重复提交冲突，请刷新后重试。" },
  { prefix: "invalid ", text: "请求参数无效，请检查后重试。" },
  { prefix: "illegal transition", text: "当前状态不支持该操作。" },
  { prefix: "out of stock", text: "库存不足，请调整后重试。" },
  { prefix: "sku cannot be added while", text: "当前商品状态不可添加 SKU。" },
  { prefix: "product cannot be edited while", text: "草稿或已驳回的商品才可编辑。" },
  { prefix: "product cannot be submitted from status", text: "当前商品状态无法提交审核。" },
  { prefix: "product is ", text: "当前商品状态无法提交审核。" },
  { prefix: "logoUrl must be", text: "Logo 地址需为 http(s) 链接或站内静态路径。" },
  { prefix: "categoryId must reference", text: "请选择已启用的二级类目。" },
  { prefix: "note is required", text: "请填写拒绝原因。" }
]

const hasChinese = (value: string): boolean => /[\u4e00-\u9fff]/.test(value)

const localize = (raw: string): string => {
  const message = raw.trim()
  if (message.length === 0) return "操作失败，请稍后重试。"
  const exact = EXACT_MESSAGES[message]
  if (exact !== undefined) return exact

  const insufficient = /^insufficient_balance:\s*available\s*(-?\d+),\s*requested\s*(-?\d+)/.exec(message)
  if (insufficient !== null) {
    const available = Number(insufficient[1])
    const requested = Number(insufficient[2])
    if (Number.isFinite(available) && Number.isFinite(requested)) {
      return `可提现余额不足（可提现 ${formatCents(available)}，申请 ${formatCents(requested)}）。`
    }
    return "可提现余额不足，请调整提现金额。"
  }

  const exceeds = /^refund_exceeds_refundable:\s*requested\s*(-?\d+),\s*refundable\s*(-?\d+)/.exec(message)
  if (exceeds !== null) {
    const refundable = Number(exceeds[2])
    if (Number.isFinite(refundable)) {
      return `申请退款金额超过可退金额（可退 ${formatCents(refundable)}）。`
    }
    return "申请退款金额超过可退金额。"
  }

  for (const rule of PREFIX_MESSAGES) {
    if (message.startsWith(rule.prefix)) return rule.text
  }

  const code = /^([a-z][a-z0-9_]*):\s/.exec(message)
  if (code !== null) {
    const matched = CODE_MESSAGES[code[1] ?? ""]
    if (matched !== undefined) return matched
  }

  if (message.endsWith(" not found")) return "数据不存在或无权访问。"
  if (hasChinese(message)) return message
  return "操作失败，请稍后重试。"
}

export const localizeTenantError = (error: unknown): string => localize(messageOfError(error))
