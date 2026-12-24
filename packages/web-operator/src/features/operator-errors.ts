import { messageOfError } from "@fox-mall/web-core"

const EXACT_MESSAGES: Readonly<Record<string, string>> = {
  "category slug exists": "类目 Slug 已存在，请更换后重试。",
  "category has child categories": "该类目下仍有二级类目，请先删除二级类目。",
  "category has products": "该类目下仍有关联商品，请先调整商品类目。",
  "parent category not found": "所选一级类目不存在，请刷新后重试。",
  "only two category levels are supported": "类目仅支持两级，不能继续添加下级类目。",
  "slug must match ^[a-z0-9][a-z0-9-]{0,63}$":
    "类目 Slug 格式不正确：需以小写字母或数字开头，仅可包含小写字母、数字和连字符，最长 64 位。",
  "name is required": "请填写类目名称。",
  "sort must be a safe integer": "排序需为整数。",
  "title is required": "请填写标题。",
  "tag is required": "请填写活动标签。",
  "description is required": "请填写活动描述。",
  "imageUrl must be an http(s) URL or static path":
    "图片地址需为 http(s) 链接或以 / 开头的站内静态路径。",
  "linkTarget must be empty when linkType is none": "跳转类型为无跳转时不能填写跳转目标。",
  "startAtMs must be a non-negative integer": "开始时间格式无效。",
  "endAtMs must be a non-negative integer": "结束时间格式无效。",
  "endAtMs must be greater than startAtMs": "结束时间需晚于开始时间。",
  "key must match ^[a-z0-9][a-z0-9-]{0,63}$":
    "推荐位标识格式不正确：需以小写字母或数字开头，仅可包含小写字母、数字和连字符，最长 64 位。",
  "recommendation slot key exists": "推荐位标识已存在，请更换后重试。",
  "cross_tenant_forbidden": "无权访问该租户数据。",
  "tenant_not_active": "当前租户未激活，无法执行该操作。"
}

const PREFIX_MESSAGES: ReadonlyArray<{ readonly prefix: string; readonly message: string }> = [
  {
    prefix: "linkTarget is required for linkType ",
    message: "请填写跳转目标，或将跳转类型设为无跳转。"
  },
  {
    prefix: "recommendation product must exist and be approved: ",
    message: "所选商品不存在或未通过审核，请刷新后重试。"
  },
  {
    prefix: "activity product must exist and be approved: ",
    message: "所选商品不存在或未通过审核，请刷新后重试。"
  },
  { prefix: "platform_role_required", message: "仅平台管理员可操作。" },
  { prefix: "missing_permission", message: "当前账号无权执行该操作。" },
  {
    prefix: "idempotency key conflict: ",
    message: "请求重复提交，请刷新后重试。"
  }
]

const NOT_FOUND_MESSAGES: ReadonlyArray<{ readonly pattern: RegExp; readonly message: string }> = [
  { pattern: /^category \S+ not found$/, message: "类目不存在或已被删除，请刷新后重试。" },
  { pattern: /^banner \S+ not found$/, message: "Banner 不存在或已被删除，请刷新后重试。" },
  {
    pattern: /^recommendation_slot \S+ not found$/,
    message: "推荐位不存在或已被删除，请刷新后重试。"
  },
  {
    pattern: /^activity_section \S+ not found$/,
    message: "活动专区不存在或已被删除，请刷新后重试。"
  }
]

export const operatorErrorMessageOf = (error: unknown): string => {
  const raw = messageOfError(error)
  const exact = EXACT_MESSAGES[raw]
  if (exact !== undefined) return exact
  for (const rule of PREFIX_MESSAGES) {
    if (raw.startsWith(rule.prefix)) return rule.message
  }
  for (const rule of NOT_FOUND_MESSAGES) {
    if (rule.pattern.test(raw)) return rule.message
  }
  return raw
}
