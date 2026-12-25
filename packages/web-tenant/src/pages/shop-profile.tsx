import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertTriangle,
  Check,
  Download,
  Images,
  KeyRound,
  LayoutGrid,
  Loader2,
  Megaphone,
  Palette,
  Printer,
  Smartphone,
  Store
} from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  PageHeader,
  Select,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  cn,
  expectData,
  messageOfError,
  useSession,
  useToast,
  type NotificationSettings,
  type QualificationItem,
  type SettingsView,
  type ShopSettingsProfile,
  type Subaccount,
  type SubaccountsResponse
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { exportMerchantCsv } from "@/lib/download"
import { localizeTenantError } from "@/lib/error-text"
import { initialsOf } from "@/lib/merchant-format"
import { formatTimestamp } from "@/lib/time"

const SETTINGS_QUERY_KEY = ["merchant", "settings"] as const
const SUBACCOUNTS_QUERY_KEY = ["merchant", "subaccounts"] as const
const LEGACY_PROFILE_QUERY_KEY = ["tenant", "shop-profile"] as const

const BUSINESS_STATUS_OPTIONS: ReadonlyArray<string> = ["营业中", "休息中", "停业整顿"]
const DEFAULT_SUBACCOUNT_PASSWORD = "Abcd1234"

type ProfileTab = "settings" | "accounts" | "profile"

const subaccountErrorText = (error: unknown): string => {
  const message = messageOfError(error)
  if (message.includes("primary_admin_immutable")) return "主管理员不可停用"
  if (message.includes("username already exists")) return "登录账号已存在，请更换后重试。"
  if (message.includes("role not allowed")) return "请选择有效的员工角色。"
  if (message.includes("name and username are required")) return "请填写姓名与登录账号。"
  return localizeTenantError(error)
}

interface SettingsProfileDraft {
  readonly displayName: string
  readonly announcement: string
  readonly mainCategory: string
  readonly intro: string
  readonly businessStatus: string
  readonly deliveryScope: string
  readonly theme: string
}

const draftFromProfile = (profile: ShopSettingsProfile): SettingsProfileDraft => ({
  displayName: profile.displayName,
  announcement: profile.announcement,
  mainCategory: profile.mainCategory,
  intro: profile.intro,
  businessStatus: profile.businessStatus.trim().length > 0 ? profile.businessStatus : "营业中",
  deliveryScope: profile.deliveryScope,
  theme: profile.theme
})

const ShopInfoCard = ({ profile }: { readonly profile: ShopSettingsProfile }) => {
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [draft, setDraft] = useState<SettingsProfileDraft | undefined>(undefined)
  const [formError, setFormError] = useState<string | undefined>(undefined)
  const form = draft ?? draftFromProfile(profile)

  const updateMutation = useMutation({
    mutationFn: async (input: SettingsProfileDraft) =>
      expectData(
        await api.PUT("/merchant/ops/settings/profile", {
          body: {
            displayName: input.displayName.trim(),
            announcement: input.announcement.trim(),
            mainCategory: input.mainCategory.trim(),
            intro: input.intro.trim(),
            businessStatus: input.businessStatus,
            deliveryScope: input.deliveryScope.trim(),
            theme: input.theme.trim()
          }
        })
      )
  })

  const setField = (key: keyof SettingsProfileDraft, value: string) => {
    setDraft({ ...form, [key]: value })
    setFormError(undefined)
  }

  const statusOptions = BUSINESS_STATUS_OPTIONS.includes(form.businessStatus)
    ? BUSINESS_STATUS_OPTIONS
    : [form.businessStatus, ...BUSINESS_STATUS_OPTIONS]

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (updateMutation.isPending) return
    if (form.displayName.trim().length === 0) {
      setFormError("请填写店铺名称。")
      return
    }
    if (form.mainCategory.trim().length === 0) {
      setFormError("请填写主营类目。")
      return
    }
    if (form.theme.trim().length === 0) {
      setFormError("请填写主题模板。")
      return
    }
    setFormError(undefined)
    try {
      const data = await updateMutation.mutateAsync(form)
      queryClient.setQueryData<SettingsView>(SETTINGS_QUERY_KEY, data)
      void queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY })
      setDraft(undefined)
      toast({ title: "店铺信息已保存", description: "买家端店铺主页已同步更新。", tone: "success" })
    } catch (error) {
      const text = localizeTenantError(error)
      setFormError(text)
      toast({ title: "店铺信息保存失败", description: text, tone: "error" })
    }
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader className="border-b border-border px-5 py-4">
        <CardTitle>店铺信息</CardTitle>
        <CardDescription className="mt-1">
          设置买家端展示的店铺基础资料、营业状态与配送范围，保存后即时生效
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-4">
        <form
          className="flex flex-col gap-4"
          data-testid="settings-profile-form"
          onSubmit={(event) => void handleSubmit(event)}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="店铺名称" htmlFor="settings-display-name">
              <Input
                id="settings-display-name"
                data-testid="settings-display-name"
                value={form.displayName}
                maxLength={40}
                placeholder="例如：中山火炬母婴生活馆"
                onChange={(event) => setField("displayName", event.target.value)}
              />
            </Field>
            <Field label="主营类目" htmlFor="settings-main-category" hint="多个类目可用「 / 」分隔">
              <Input
                id="settings-main-category"
                data-testid="settings-main-category"
                value={form.mainCategory}
                placeholder="例如：母婴用品 / 生鲜 / 月子餐"
                onChange={(event) => setField("mainCategory", event.target.value)}
              />
            </Field>
          </div>

          <Field label="店铺简介" htmlFor="settings-intro">
            <Textarea
              id="settings-intro"
              data-testid="settings-intro"
              rows={3}
              value={form.intro}
              placeholder="例如：服务火炬开发区周边家庭，提供母婴用品、生鲜与月子餐配送。"
              onChange={(event) => setField("intro", event.target.value)}
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="营业状态" htmlFor="settings-business-status">
              <Select
                id="settings-business-status"
                data-testid="settings-business-status"
                value={form.businessStatus}
                onChange={(event) => setField("businessStatus", event.target.value)}
              >
                {statusOptions.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="配送范围" htmlFor="settings-delivery-scope">
              <Input
                id="settings-delivery-scope"
                data-testid="settings-delivery-scope"
                value={form.deliveryScope}
                placeholder="例如：火炬开发区 5 公里内"
                onChange={(event) => setField("deliveryScope", event.target.value)}
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="主题模板" htmlFor="settings-theme" hint="同步展示在右侧「店铺装修 · 主题模板」">
              <Input
                id="settings-theme"
                data-testid="settings-theme"
                value={form.theme}
                placeholder="例如：母婴暖色"
                onChange={(event) => setField("theme", event.target.value)}
              />
            </Field>
            <Field label="店铺公告" htmlFor="settings-announcement" hint="选填，将展示在买家端店铺页顶部">
              <Textarea
                id="settings-announcement"
                data-testid="settings-announcement"
                rows={2}
                value={form.announcement}
                placeholder="例如：今日 17:00 前下单当日达"
                onChange={(event) => setField("announcement", event.target.value)}
              />
            </Field>
          </div>

          {formError === undefined ? null : (
            <Alert tone="error" data-testid="settings-profile-error">
              {formError}
            </Alert>
          )}

          <div className="flex justify-end">
            <Button type="submit" data-testid="settings-profile-save" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? (
                <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
              ) : null}
              {updateMutation.isPending ? "保存中…" : "保存修改"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

const DecorCard = ({ profile }: { readonly profile: ShopSettingsProfile }) => {
  const { toast } = useToast()

  const carouselText =
    profile.carouselNote.trim().length > 0
      ? profile.carouselNote.trim()
      : `${profile.carouselCount} 张`
  const announcementText = profile.announcement.trim()
  const categoriesText =
    profile.categories.length > 0 ? profile.categories.join(" / ") : "暂未设置分类导航"
  const themeText = profile.theme.trim()

  const rows: ReadonlyArray<{
    readonly key: string
    readonly icon: typeof Images
    readonly title: string
    readonly desc: string
    readonly actionLabel: string
    readonly onAction: () => void
  }> = [
    {
      key: "carousel",
      icon: Images,
      title: "首页轮播",
      desc: carouselText,
      actionLabel: "配置",
      onAction: () => toast({ title: "打开轮播配置", description: "轮播配置入口暂未接入，当前为占位提示。" })
    },
    {
      key: "announcement",
      icon: Megaphone,
      title: "店铺公告",
      desc: announcementText.length > 0 ? `「${announcementText}」` : "暂未设置店铺公告",
      actionLabel: "编辑",
      onAction: () =>
        toast({
          title: "打开公告编辑",
          description:
            announcementText.length > 0
              ? announcementText
              : "可在左侧「店铺信息 · 店铺公告」中填写并保存。"
        })
    },
    {
      key: "categories",
      icon: LayoutGrid,
      title: "分类导航",
      desc: categoriesText,
      actionLabel: "排序",
      onAction: () => toast({ title: "打开分类排序", description: categoriesText })
    },
    {
      key: "theme",
      icon: Palette,
      title: "主题模板",
      desc: themeText.length > 0 ? `${themeText} · 已应用` : "暂未设置主题模板",
      actionLabel: "更换",
      onAction: () =>
        toast({ title: "打开模板市场", description: "主题模板市场暂未接入，当前为占位提示。" })
    }
  ]

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3">
        <CardTitle>店铺装修</CardTitle>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="px-1.5 text-primary hover:text-primary"
          data-testid="shop-decor-edit"
          onClick={() =>
            toast({
              title: "打开装修编辑器（拖拽模块）",
              description: "装修编辑器暂未接入，当前为占位提示。"
            })
          }
        >
          编辑 ›
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col pt-2 pb-4">
        {rows.map((row) => {
          const Icon = row.icon
          return (
            <div
              key={row.key}
              data-testid={`shop-decor-row-${row.key}`}
              className="flex items-center gap-3 border-b border-border py-2.5 last:border-b-0"
            >
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/12 text-sky-700"
              >
                <Icon className="size-4" strokeWidth={1.7} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{row.title}</p>
                <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground" title={row.desc}>
                  {row.desc}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="h-auto shrink-0 px-1.5 text-primary hover:text-primary"
                onClick={row.onAction}
              >
                {row.actionLabel}
              </Button>
            </div>
          )
        })}
        <Button
          type="button"
          variant="outline"
          className="mt-3 w-full"
          data-testid="shop-preview-toast"
          onClick={() =>
            toast({
              title: "手机预览",
              description: "手机预览二维码暂未接入，当前为占位提示（不会生成二维码）。"
            })
          }
        >
          <Smartphone className="size-4" strokeWidth={1.7} />
          手机预览
        </Button>
      </CardContent>
    </Card>
  )
}

const QualificationsCard = ({
  items,
  statusLabel
}: {
  readonly items: ReadonlyArray<QualificationItem>
  readonly statusLabel: string
}) => {
  const { toast } = useToast()
  const hasWarning = items.some((item) => item.tone === "warn")

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3">
        <CardTitle>资质认证</CardTitle>
        <Badge variant={hasWarning ? "warning" : "success"}>{statusLabel}</Badge>
      </CardHeader>
      <CardContent className="flex flex-col pt-2 pb-3">
        {items.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">暂无资质认证项</p>
        ) : (
          items.map((item) => {
            const ok = item.tone === "ok"
            const detail =
              item.note.trim().length > 0 ? `${item.statusLabel} · ${item.note}` : item.statusLabel
            return (
              <div
                key={item.id}
                data-testid="qualification-row"
                data-qualification-tone={item.tone}
                className="flex items-center gap-3 border-b border-border py-2.5 last:border-0"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-lg",
                    ok ? "bg-emerald-500/12 text-emerald-700" : "bg-amber-500/15 text-amber-700"
                  )}
                >
                  {ok ? (
                    <Check className="size-4" strokeWidth={2} />
                  ) : (
                    <AlertTriangle className="size-4" strokeWidth={1.7} />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{item.name}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{detail}</p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className={cn(
                    "h-auto shrink-0 px-1.5",
                    ok
                      ? "text-primary hover:text-primary"
                      : "text-amber-700 hover:bg-amber-500/10 hover:text-amber-800"
                  )}
                  data-testid="qualification-action"
                  onClick={() =>
                    toast(
                      ok
                        ? { title: "查看证照", description: `${item.name} · ${item.statusLabel}` }
                        : { title: "打开材料上传", description: `${item.name} · ${item.statusLabel}` }
                    )
                  }
                >
                  {ok ? "查看" : "去补充"}
                </Button>
              </div>
            )
          })
        )}
      </CardContent>
    </Card>
  )
}

const NOTIFICATION_FIELDS: ReadonlyArray<{
  readonly key: keyof NotificationSettings
  readonly title: string
  readonly desc: string
  readonly testId: string
}> = [
  { key: "newOrder", title: "新订单提醒", desc: "短信 + App 推送", testId: "settings-notification-new-order" },
  { key: "afterSale", title: "售后与差评提醒", desc: "实时推送", testId: "settings-notification-after-sale" },
  { key: "contractExpiry", title: "合同到期提醒", desc: "提前 30 / 15 / 7 天", testId: "settings-notification-contract" }
]

const NotificationsCard = ({ notifications }: { readonly notifications: NotificationSettings }) => {
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [draft, setDraft] = useState<NotificationSettings | undefined>(undefined)
  const current = draft ?? notifications

  const saveMutation = useMutation({
    mutationFn: async (input: NotificationSettings) =>
      expectData(
        await api.PUT("/merchant/ops/settings/notifications", {
          body: {
            newOrder: input.newOrder,
            afterSale: input.afterSale,
            contractExpiry: input.contractExpiry
          }
        })
      )
  })

  const persist = async (next: NotificationSettings, successDescription: string) => {
    try {
      const data = await saveMutation.mutateAsync(next)
      queryClient.setQueryData<SettingsView>(SETTINGS_QUERY_KEY, data)
      void queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY })
      setDraft(undefined)
      toast({ title: "通知设置已保存", description: successDescription, tone: "success" })
    } catch (error) {
      setDraft(undefined)
      const text = localizeTenantError(error)
      toast({ title: "通知设置保存失败", description: text, tone: "error" })
    }
  }

  const handleToggle = (
    field: (typeof NOTIFICATION_FIELDS)[number],
    checked: boolean
  ): void => {
    if (saveMutation.isPending) return
    const next: NotificationSettings = { ...current, [field.key]: checked }
    setDraft(next)
    void persist(next, `${field.title}已${checked ? "开启" : "关闭"}。`)
  }

  const handleSave = (): void => {
    if (saveMutation.isPending) return
    void persist(current, "消息通知设置已更新。")
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>消息通知</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col pt-2 pb-4">
        {NOTIFICATION_FIELDS.map((field) => {
          const checked = current[field.key]
          return (
            <div
              key={field.key}
              className="flex items-center gap-3 border-b border-border py-2.5 last:border-b-0"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-foreground">{field.title}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{field.desc}</p>
              </div>
              <span
                className={cn(
                  "shrink-0 text-xs",
                  checked ? "text-emerald-700" : "text-muted-foreground"
                )}
              >
                {checked ? "已开启" : "已关闭"}
              </span>
              <Switch
                checked={checked}
                disabled={saveMutation.isPending}
                aria-label={field.title}
                data-testid={field.testId}
                onCheckedChange={(value) => handleToggle(field, value)}
              />
            </div>
          )
        })}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            开关切换即保存，也可点击右侧按钮再次提交当前设置。
          </p>
          <Button
            type="button"
            size="sm"
            data-testid="settings-notifications-save"
            disabled={saveMutation.isPending}
            onClick={handleSave}
          >
            {saveMutation.isPending ? (
              <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
            ) : null}
            {saveMutation.isPending ? "保存中…" : "保存通知设置"}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

interface SubaccountDraft {
  readonly name: string
  readonly username: string
  readonly role: string
  readonly password: string
}

const emptySubaccountDraft = (role: string): SubaccountDraft => ({
  name: "",
  username: "",
  role,
  password: ""
})

const SubaccountsTab = () => {
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [exporting, setExporting] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [draft, setDraft] = useState<SubaccountDraft>(emptySubaccountDraft(""))
  const [formError, setFormError] = useState<string | undefined>(undefined)

  const subaccountsQuery = useQuery({
    queryKey: SUBACCOUNTS_QUERY_KEY,
    queryFn: async () => expectData(await api.GET("/merchant/ops/subaccounts"))
  })

  const createMutation = useMutation({
    mutationFn: async (input: SubaccountDraft) => {
      const name = input.name.trim()
      const username = input.username.trim()
      const password = input.password.trim()
      const body =
        password.length > 0
          ? { name, username, role: input.role, password }
          : { name, username, role: input.role }
      return expectData(await api.POST("/merchant/ops/subaccounts", { body }))
    }
  })

  const toggleMutation = useMutation({
    mutationFn: async (id: string) =>
      expectData(await api.POST("/merchant/ops/subaccounts/{id}/toggle", { params: { path: { id } } }))
  })

  const resetMutation = useMutation({
    mutationFn: async (id: string) =>
      expectData(
        await api.POST("/merchant/ops/subaccounts/{id}/reset-password", { params: { path: { id } } })
      )
  })

  const data = subaccountsQuery.data
  const subaccounts = data?.subaccounts ?? []
  const roleOptions = data?.roleOptions ?? []
  const enabledCount = subaccounts.filter((account) => account.status === "active").length
  const disabledCount = subaccounts.length - enabledCount
  const anyPending = toggleMutation.isPending || resetMutation.isPending
  const selectedRole = roleOptions.some((option) => option.role === draft.role)
    ? draft.role
    : (roleOptions[0]?.role ?? "")

  const openCreate = () => {
    setDraft(emptySubaccountDraft(roleOptions[0]?.role ?? ""))
    setFormError(undefined)
    setDialogOpen(true)
  }

  const closeCreate = () => {
    if (createMutation.isPending) return
    setDialogOpen(false)
    setFormError(undefined)
  }

  const updateDraft = (key: keyof SubaccountDraft, value: string) => {
    setDraft((prev) => ({ ...prev, [key]: value }))
    setFormError(undefined)
  }

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const result = await exportMerchantCsv("subaccounts")
      toast({ title: "已导出员工账号清单", description: result.filename, tone: "success" })
    } catch (error) {
      toast({ title: "导出失败", description: localizeTenantError(error), tone: "error" })
    } finally {
      setExporting(false)
    }
  }

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (createMutation.isPending) return
    const name = draft.name.trim()
    const username = draft.username.trim()
    if (name.length === 0) {
      setFormError("请填写姓名。")
      return
    }
    if (username.length === 0) {
      setFormError("请填写登录账号。")
      return
    }
    if (selectedRole.length === 0) {
      setFormError("请选择有效的员工角色。")
      return
    }
    const password = draft.password.trim()
    try {
      const result = await createMutation.mutateAsync({ ...draft, name, username, role: selectedRole })
      queryClient.setQueryData<SubaccountsResponse>(SUBACCOUNTS_QUERY_KEY, result)
      void queryClient.invalidateQueries({ queryKey: SUBACCOUNTS_QUERY_KEY })
      setDialogOpen(false)
      setFormError(undefined)
      toast({
        title: "账号已创建",
        description: `「${name}」的登录账号为 ${username}，临时密码 ${
          password.length > 0 ? password : DEFAULT_SUBACCOUNT_PASSWORD
        }，请提醒员工首次登录后修改。`,
        tone: "success"
      })
    } catch (error) {
      const text = subaccountErrorText(error)
      setFormError(text)
      toast({ title: "创建账号失败", description: text, tone: "error" })
    }
  }

  const handleToggle = (account: Subaccount) => {
    if (anyPending) return
    toggleMutation.mutate(account.id, {
      onSuccess: (result) => {
        queryClient.setQueryData<SubaccountsResponse>(SUBACCOUNTS_QUERY_KEY, result)
        void queryClient.invalidateQueries({ queryKey: SUBACCOUNTS_QUERY_KEY })
        const nowDisabled = account.status === "active"
        toast({
          title: nowDisabled ? "账号已停用" : "账号已启用",
          description: nowDisabled
            ? `${account.name}（${account.username}）已无法登录后台，历史单据保留可查。`
            : `${account.name}（${account.username}）已恢复登录后台。`,
          tone: "success"
        })
      },
      onError: (error) => {
        toast({ title: "账号状态更新失败", description: subaccountErrorText(error), tone: "error" })
      }
    })
  }

  const handleReset = (account: Subaccount) => {
    if (anyPending) return
    resetMutation.mutate(account.id, {
      onSuccess: (result) => {
        queryClient.setQueryData<SubaccountsResponse>(SUBACCOUNTS_QUERY_KEY, result)
        void queryClient.invalidateQueries({ queryKey: SUBACCOUNTS_QUERY_KEY })
        toast({
          title: "密码已重置",
          description: `${account.name}（${account.username}）的临时密码已重置为 ${DEFAULT_SUBACCOUNT_PASSWORD}，请提醒员工首次登录后修改。`,
          tone: "success"
        })
      },
      onError: (error) => {
        toast({ title: "重置密码失败", description: subaccountErrorText(error), tone: "error" })
      }
    })
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <CardTitle>员工账号</CardTitle>
          <CardDescription className="mt-1">
            为本店员工开通后台账号并分配角色 · 启用中 {enabledCount} 个 · 已停用 {disabledCount} 个
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span data-testid="subaccount-export" className="inline-flex">
            <Button
              type="button"
              variant="outline"
              data-testid="export-csv"
              disabled={exporting}
              onClick={() => void handleExport()}
            >
              {exporting ? (
                <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
              ) : (
                <Download className="size-4" strokeWidth={1.7} />
              )}
              导出
            </Button>
          </span>
          <Button type="button" data-testid="subaccount-create" onClick={openCreate}>
            ＋ 新增账号
          </Button>
        </div>
      </CardHeader>

      {subaccountsQuery.isPending ? (
        <LoadingState label="正在加载员工账号…" />
      ) : subaccountsQuery.isError ? (
        <ErrorState
          message={localizeTenantError(subaccountsQuery.error)}
          onRetry={() => void subaccountsQuery.refetch()}
        />
      ) : subaccounts.length === 0 ? (
        <EmptyState
          title="暂无员工账号"
          description="点击「＋ 新增账号」为店员开通后台登录账号并分配角色，账号创建后默认启用。"
          className="m-4"
          action={
            <Button type="button" size="sm" data-testid="subaccount-empty-create" onClick={openCreate}>
              新增员工账号
            </Button>
          }
        />
      ) : (
        <Table className="min-w-[640px]">
          <TableHeader className="bg-muted/40">
            <TableRow>
              <TableHead>姓名</TableHead>
              <TableHead>角色</TableHead>
              <TableHead>状态</TableHead>
              <TableHead>操作</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {subaccounts.map((account) => {
              const primary = account.role === "merchant_admin"
              const togglePending = toggleMutation.isPending && toggleMutation.variables === account.id
              const resetPending = resetMutation.isPending && resetMutation.variables === account.id
              return (
                <TableRow
                  key={account.id}
                  data-testid="subaccount-row"
                  data-subaccount-id={account.id}
                  data-subaccount-status={account.status}
                  data-subaccount-role={account.role}
                >
                  <TableCell>
                    <div className="flex items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className={cn(
                          "flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                          primary ? "bg-primary/12 text-primary" : "bg-muted text-muted-foreground"
                        )}
                      >
                        {initialsOf(account.name)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{account.name}</p>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">{account.username}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={primary ? "default" : "outline"}>{account.roleLabel}</Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={account.status === "active" ? "success" : "secondary"}>
                      {account.status === "active" ? "启用" : "停用"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-0.5 whitespace-nowrap">
                      {primary ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="px-1.5 text-muted-foreground hover:text-foreground"
                          data-testid="subaccount-primary-locked"
                          title="主管理员不可停用"
                          aria-label="主管理员不可停用"
                          onClick={() =>
                            toast({
                              title: "主管理员不可停用",
                              description: "主管理员账号由平台初始化，不能停用或重置密码。"
                            })
                          }
                        >
                          —
                        </Button>
                      ) : (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className={cn(
                              "px-1.5",
                              account.status === "active"
                                ? "text-muted-foreground hover:text-destructive"
                                : "text-primary hover:text-primary"
                            )}
                            data-testid="subaccount-toggle"
                            disabled={anyPending}
                            onClick={() => handleToggle(account)}
                          >
                            {togglePending ? (
                              <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
                            ) : null}
                            {account.status === "active" ? "停用" : "启用"}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            className="px-1.5 text-muted-foreground hover:text-foreground"
                            data-testid="subaccount-reset"
                            disabled={anyPending}
                            onClick={() => handleReset(account)}
                          >
                            {resetPending ? (
                              <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
                            ) : (
                              <KeyRound className="size-3.5" strokeWidth={1.7} />
                            )}
                            重置密码
                          </Button>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}

      <div className="border-t border-border px-5 py-3 text-[11.5px] leading-relaxed text-muted-foreground">
        员工账号由本店自行管理，外部人员无法进入后台
      </div>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (open) setDialogOpen(true)
          else closeCreate()
        }}
      >
        <DialogContent
          data-testid="subaccount-dialog"
          className="max-h-[88vh] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto"
        >
          <form className="flex flex-col gap-4" onSubmit={(event) => void handleCreateSubmit(event)}>
            <DialogHeader>
              <DialogTitle>新增员工账号</DialogTitle>
              <DialogDescription>
                新增账号默认启用；登录账号用于登录商户后台且不可重复，临时密码留空时默认为 {DEFAULT_SUBACCOUNT_PASSWORD}。
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="姓名" htmlFor="subaccount-name">
                <Input
                  id="subaccount-name"
                  data-testid="subaccount-name-input"
                  value={draft.name}
                  maxLength={30}
                  placeholder="例如：林晓"
                  onChange={(event) => updateDraft("name", event.target.value)}
                />
              </Field>
              <Field
                label="登录账号"
                htmlFor="subaccount-username"
                hint="字母账号会自动转为小写，创建后不可重复。"
              >
                <Input
                  id="subaccount-username"
                  data-testid="subaccount-username-input"
                  value={draft.username}
                  placeholder="例如：13900000006 或 linxiao"
                  onChange={(event) => updateDraft("username", event.target.value)}
                />
              </Field>
              <Field label="角色" htmlFor="subaccount-role" hint="角色决定可访问的后台模块">
                <Select
                  id="subaccount-role"
                  data-testid="subaccount-role-select"
                  value={selectedRole}
                  onChange={(event) => updateDraft("role", event.target.value)}
                >
                  {roleOptions.map((option) => (
                    <option key={option.role} value={option.role}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="临时密码"
                htmlFor="subaccount-password"
                hint={`留空则使用默认临时密码 ${DEFAULT_SUBACCOUNT_PASSWORD}。`}
              >
                <Input
                  id="subaccount-password"
                  data-testid="subaccount-password-input"
                  value={draft.password}
                  placeholder={`选填，默认 ${DEFAULT_SUBACCOUNT_PASSWORD}`}
                  onChange={(event) => updateDraft("password", event.target.value)}
                />
              </Field>
            </div>
            <Alert tone="info">
              员工账号由本店自行管理，外部人员无法进入后台；停用后该账号立即无法登录，历史单据保留可查。
            </Alert>
            {formError === undefined ? null : (
              <Alert tone="error" data-testid="subaccount-form-error">
                {formError}
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeCreate}
                disabled={createMutation.isPending}
              >
                取消
              </Button>
              <Button type="submit" data-testid="subaccount-submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                ) : null}
                {createMutation.isPending ? "创建中…" : "创建账号"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

interface ShopProfileDraft {
  readonly displayName: string
  readonly logoUrl: string
  readonly announcement: string
}

const shortActorId = (value: string): string =>
  value.length <= 8 ? value : `${value.slice(0, 8)}…`

const isAdminSession = (roles: ReadonlyArray<string> | undefined): boolean =>
  roles !== undefined && roles.includes("merchant_admin")

const LegacyShopProfileTab = () => {
  const queryClient = useQueryClient()
  const { session } = useSession()
  const isAdmin = isAdminSession(session?.actor.roles)

  const [draft, setDraft] = useState<ShopProfileDraft | undefined>(undefined)
  const [formError, setFormError] = useState<string | undefined>(undefined)
  const [notice, setNotice] = useState<string | undefined>(undefined)

  const profileQuery = useQuery({
    queryKey: LEGACY_PROFILE_QUERY_KEY,
    queryFn: async () => expectData(await api.GET("/merchant/shop-profile"))
  })

  const updateMutation = useMutation({
    mutationFn: async (input: ShopProfileDraft) =>
      expectData(
        await api.PUT("/merchant/shop-profile", {
          body: {
            displayName: input.displayName.trim(),
            logoUrl: input.logoUrl.trim().length > 0 ? input.logoUrl.trim() : null,
            announcement: input.announcement.trim().length > 0 ? input.announcement.trim() : null
          }
        })
      ),
    onSuccess: (profile) => {
      queryClient.setQueryData(LEGACY_PROFILE_QUERY_KEY, profile)
      void queryClient.invalidateQueries({ queryKey: LEGACY_PROFILE_QUERY_KEY })
      setDraft(undefined)
      setFormError(undefined)
      setNotice("店铺资料已保存。")
    }
  })

  const profile = profileQuery.data
  const form: ShopProfileDraft = draft ?? {
    displayName: profile?.displayName ?? "",
    logoUrl: profile?.logoUrl ?? "",
    announcement: profile?.announcement ?? ""
  }

  const setField = (key: keyof ShopProfileDraft, value: string) => {
    setDraft({ ...form, [key]: value })
    setNotice(undefined)
    setFormError(undefined)
    if (updateMutation.isError) updateMutation.reset()
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isAdmin || updateMutation.isPending) return
    if (form.displayName.trim().length === 0) {
      setFormError("请填写店铺名称。")
      return
    }
    setFormError(undefined)
    setNotice(undefined)
    updateMutation.mutate(form)
  }

  const errorText =
    formError ?? (updateMutation.isError ? localizeTenantError(updateMutation.error) : undefined)

  const previewName = form.displayName.trim().length > 0 ? form.displayName.trim() : "未命名店铺"
  const previewLogo = form.logoUrl.trim()
  const previewInitial = previewName.slice(0, 1)

  return (
    <div data-testid="shop-profile-page" className="flex flex-col gap-4">
      <Alert tone="info">买家端店铺页将使用此处设置的店铺名称、Logo 与公告。</Alert>

      {profileQuery.isPending ? (
        <LoadingState label="正在加载店铺资料…" />
      ) : profileQuery.isError ? (
        <ErrorState
          message={localizeTenantError(profileQuery.error)}
          onRetry={() => void profileQuery.refetch()}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">基本资料</CardTitle>
              <CardDescription>
                <span title={profile?.updatedBy ?? ""}>
                  最近更新：商户管理员（
                  {profile?.updatedBy === undefined || profile.updatedBy.length === 0
                    ? "-"
                    : shortActorId(profile.updatedBy)}
                  ） · {formatTimestamp(profile?.updatedAtMs ?? Number.NaN)}
                </span>
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-3">
              <form
                className="flex flex-col gap-4"
                data-testid="shop-profile-form"
                onSubmit={handleSubmit}
              >
                {!isAdmin ? (
                  <Alert tone="info">仅商户管理员可编辑店铺资料，当前账号为只读。</Alert>
                ) : null}
                <Field label="店铺名称" htmlFor="shop-profile-name">
                  <Input
                    id="shop-profile-name"
                    data-testid="shop-profile-name-input"
                    placeholder="例如：星河优选旗舰店"
                    value={form.displayName}
                    disabled={!isAdmin}
                    onChange={(event) => setField("displayName", event.target.value)}
                  />
                </Field>
                <Field
                  label="店铺 Logo 地址"
                  htmlFor="shop-profile-logo"
                  hint="选填，填写图片 URL；留空则不展示 Logo。"
                >
                  <Input
                    id="shop-profile-logo"
                    data-testid="shop-profile-logo-input"
                    placeholder="https://example.com/logo.png"
                    value={form.logoUrl}
                    disabled={!isAdmin}
                    onChange={(event) => setField("logoUrl", event.target.value)}
                  />
                </Field>
                <Field
                  label="店铺公告"
                  htmlFor="shop-profile-announcement"
                  hint="选填，将展示在买家端店铺页顶部。"
                >
                  <Textarea
                    id="shop-profile-announcement"
                    data-testid="shop-profile-announcement-input"
                    placeholder="例如：本周全场满 199 包邮。"
                    value={form.announcement}
                    disabled={!isAdmin}
                    onChange={(event) => setField("announcement", event.target.value)}
                  />
                </Field>

                {notice === undefined ? null : (
                  <Alert tone="success" data-testid="shop-profile-success">
                    {notice}
                  </Alert>
                )}
                {errorText === undefined ? null : (
                  <Alert tone="error" data-testid="shop-profile-error">
                    {errorText}
                  </Alert>
                )}

                <div className="flex justify-end">
                  <span data-testid="shop-profile-save" className="inline-flex">
                    <Button
                      type="submit"
                      data-testid="shop-profile-submit"
                      disabled={!isAdmin || updateMutation.isPending}
                    >
                      {updateMutation.isPending ? (
                        <>
                          <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                          保存中…
                        </>
                      ) : (
                        "保存店铺资料"
                      )}
                    </Button>
                  </span>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="h-fit">
            <CardHeader>
              <CardTitle className="text-base">买家端预览</CardTitle>
              <CardDescription>以下为买家在店铺页看到的效果。</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 pt-3">
              <div className="flex items-center gap-3">
                {previewLogo.length > 0 ? (
                  <img
                    src={previewLogo}
                    alt="店铺 Logo"
                    className="size-12 shrink-0 rounded-lg border border-border object-cover"
                  />
                ) : (
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-lg font-semibold text-primary">
                    {previewInitial}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">{previewName}</p>
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Store className="size-3.5" strokeWidth={1.7} />
                    店铺主页
                  </p>
                </div>
              </div>
              {form.announcement.trim().length > 0 ? (
                <p className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs whitespace-pre-line text-muted-foreground">
                  {form.announcement.trim()}
                </p>
              ) : (
                <p className="rounded-lg border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                  暂无店铺公告
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}

export const ShopProfilePage = () => {
  const [tab, setTab] = useState<ProfileTab>("settings")

  const settingsQuery = useQuery({
    queryKey: SETTINGS_QUERY_KEY,
    queryFn: async () => expectData(await api.GET("/merchant/ops/settings"))
  })

  const view = settingsQuery.data
  const description =
    view === undefined
      ? "店铺资料、员工账号与店铺装修设置"
      : `资料完整度 ${view.completenessPct}% · ${view.qualificationStatusLabel}`

  return (
    <div data-testid="page-shop-profile" className="flex flex-col gap-5">
      <PageHeader
        title="店铺设置"
        description={description}
        actions={
          <Button type="button" variant="outline" data-testid="print-page" onClick={() => window.print()}>
            <Printer className="size-4" strokeWidth={1.7} />
            打印
          </Button>
        }
      />

      <Tabs
        value={tab}
        onValueChange={(value) =>
          setTab(value === "accounts" ? "accounts" : value === "profile" ? "profile" : "settings")
        }
        className="gap-4"
      >
        <TabsList>
          <TabsTrigger value="settings" data-testid="shop-profile-tab-settings">
            店铺信息
          </TabsTrigger>
          <TabsTrigger value="accounts" data-testid="shop-profile-tab-accounts">
            员工账号
          </TabsTrigger>
          <TabsTrigger value="profile" data-testid="shop-profile-tab-profile">
            店铺资料
          </TabsTrigger>
        </TabsList>

        <TabsContent value="settings">
          {settingsQuery.isPending ? (
            <LoadingState label="正在加载店铺设置…" />
          ) : settingsQuery.isError ? (
            <ErrorState
              message={localizeTenantError(settingsQuery.error)}
              onRetry={() => void settingsQuery.refetch()}
            />
          ) : view === undefined ? null : (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
              <ShopInfoCard profile={view.profile} />
              <div className="flex flex-col gap-4">
                <DecorCard profile={view.profile} />
                <QualificationsCard
                  items={view.qualifications}
                  statusLabel={view.qualificationStatusLabel}
                />
                <NotificationsCard notifications={view.notifications} />
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="accounts">
          <SubaccountsTab />
        </TabsContent>

        <TabsContent value="profile">
          <LegacyShopProfileTab />
        </TabsContent>
      </Tabs>
    </div>
  )
}
