import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Image as ImageIcon, Pencil, Plus, Trash2 } from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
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
  Textarea,
  expectData,
  useSession,
  type PlatformActivitySection,
  type PlatformBanner,
  type PlatformRecommendationSlot,
  type ProductWithSkus
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { formatDateTimeValue } from "@/features/format"
import { operatorErrorMessageOf } from "@/features/operator-errors"
import {
  bannerLinkTypeLabels,
  contentStatusLabels,
  contentStatusTone,
  type BannerLinkType
} from "@/lib/labels"

type ContentTab = "banners" | "recommendations" | "activities"

const TABS: ReadonlyArray<{ readonly id: ContentTab; readonly label: string }> = [
  { id: "banners", label: "Banner 轮播" },
  { id: "recommendations", label: "推荐位" },
  { id: "activities", label: "活动专区" }
]

const LINK_TYPE_OPTIONS: ReadonlyArray<{
  readonly value: BannerLinkType
  readonly label: string
}> = [
  { value: "none", label: bannerLinkTypeLabels.none },
  { value: "category", label: bannerLinkTypeLabels.category },
  { value: "product", label: bannerLinkTypeLabels.product },
  { value: "shop", label: bannerLinkTypeLabels.shop },
  { value: "search", label: bannerLinkTypeLabels.search }
]

const pad2 = (value: number): string => String(value).padStart(2, "0")

const toDateTimeLocal = (ms: number | string | null): string => {
  if (ms === null) return ""
  const value = typeof ms === "number" ? ms : Number(ms)
  if (!Number.isFinite(value)) return ""
  const date = new Date(value)
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}T${pad2(date.getUTCHours())}:${pad2(date.getUTCMinutes())}`
}

type ParsedTime = { readonly ok: true; readonly ms: number | null } | { readonly ok: false }

const parseDateTimeLocal = (value: string): ParsedTime => {
  const trimmed = value.trim()
  if (trimmed === "") return { ok: true, ms: null }
  const ms = Date.parse(`${trimmed}Z`)
  if (Number.isNaN(ms)) return { ok: false }
  return { ok: true, ms }
}

const parseSortInput = (input: string): number | undefined => {
  const trimmed = input.trim()
  if (!/^\d+$/.test(trimmed)) return undefined
  const value = Number(trimmed)
  return Number.isSafeInteger(value) ? value : undefined
}

const formatWindow = (startAtMs: number | string | null, endAtMs: number | string | null): string => {
  if (startAtMs === null && endAtMs === null) return "长期"
  const start = startAtMs === null ? "不限" : formatDateTimeValue(startAtMs)
  const end = endAtMs === null ? "不限" : formatDateTimeValue(endAtMs)
  return `${start} 至 ${end}`
}

type TimeWindowResult =
  | { readonly ok: true; readonly startAtMs: number | null; readonly endAtMs: number | null }
  | { readonly ok: false; readonly message: string }

const resolveTimeWindow = (startInput: string, endInput: string): TimeWindowResult => {
  const start = parseDateTimeLocal(startInput)
  if (!start.ok) return { ok: false, message: "开始时间格式无效。" }
  const end = parseDateTimeLocal(endInput)
  if (!end.ok) return { ok: false, message: "结束时间格式无效。" }
  if (start.ms !== null && end.ms !== null && end.ms <= start.ms) {
    return { ok: false, message: "结束时间需晚于开始时间。" }
  }
  return { ok: true, startAtMs: start.ms, endAtMs: end.ms }
}

const fetchApprovedProducts = async (): Promise<ProductWithSkus[]> =>
  expectData(
    await api.GET("/platform/products", { params: { query: { status: "approved" } } })
  ).products

const activeStatus = (active: boolean): "active" | "inactive" => (active ? "active" : "inactive")

const BannerThumb = ({ src, alt }: { readonly src: string; readonly alt: string }) => {
  const [failed, setFailed] = useState(false)
  if (src.trim() === "" || failed) {
    return (
      <span className="flex h-16 w-28 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
        <ImageIcon className="size-5" strokeWidth={1.7} />
      </span>
    )
  }
  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className="h-16 w-28 shrink-0 rounded-lg border border-border bg-muted object-cover"
    />
  )
}

type ProductPickerProps = {
  readonly products: ReadonlyArray<ProductWithSkus>
  readonly isLoading: boolean
  readonly errorMessage: string | undefined
  readonly onRetry: () => void
  readonly selectedIds: ReadonlyArray<string>
  readonly onToggle: (id: string) => void
  readonly optionTestId: string
  readonly disabled: boolean
}

const ProductPicker = ({
  products,
  isLoading,
  errorMessage,
  onRetry,
  selectedIds,
  onToggle,
  optionTestId,
  disabled
}: ProductPickerProps) => (
  <div className="flex flex-col gap-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm font-medium">关联商品（已选 {selectedIds.length} 个）</p>
      <p className="text-xs text-muted-foreground">仅可选择已审核通过的商品</p>
    </div>
    {isLoading ? (
      <LoadingState label="加载已审核商品…" />
    ) : errorMessage !== undefined ? (
      <ErrorState message={errorMessage} onRetry={onRetry} />
    ) : products.length === 0 ? (
      <p className="text-xs text-muted-foreground">暂无已审核通过的商品。</p>
    ) : (
      <div className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-lg border border-border p-2">
        {products.map((product) => {
          const checked = selectedIds.includes(product.id)
          return (
            <label
              key={product.id}
              data-testid={optionTestId}
              data-product-id={product.id}
              className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted/60"
            >
              <input
                type="checkbox"
                aria-label={product.title}
                className="size-4 accent-primary"
                checked={checked}
                disabled={disabled}
                onChange={() => onToggle(product.id)}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{product.title}</span>
                <span className="block truncate font-mono text-[11px] text-muted-foreground">
                  {product.id}
                </span>
              </span>
            </label>
          )
        })}
      </div>
    )}
    {selectedIds.length === 0 ? (
      <p className="text-xs text-muted-foreground">未选择商品时可为空保存。</p>
    ) : null}
  </div>
)

const ProductChips = ({
  ids,
  titles
}: {
  readonly ids: ReadonlyArray<string>
  readonly titles: ReadonlyMap<string, string>
}) => {
  if (ids.length === 0) {
    return <span className="text-xs text-muted-foreground">暂无关联商品</span>
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {ids.map((id) => (
        <Badge key={id} variant="outline" title={id}>
          {titles.get(id) ?? id}
        </Badge>
      ))}
    </div>
  )
}

type BannerDialogState =
  | { readonly kind: "create" }
  | { readonly kind: "edit"; readonly banner: PlatformBanner }

type BannerVariables = {
  readonly id: string | undefined
  readonly title: string
  readonly imageUrl: string
  readonly linkType: BannerLinkType
  readonly linkTarget: string | null
  readonly sort: number
  readonly active: boolean
  readonly startAtMs: number | null
  readonly endAtMs: number | null
}

const BannersTab = ({ canManage }: { readonly canManage: boolean }) => {
  const queryClient = useQueryClient()
  const [dialog, setDialog] = useState<BannerDialogState | undefined>(undefined)
  const [titleInput, setTitleInput] = useState("")
  const [imageInput, setImageInput] = useState("")
  const [linkType, setLinkType] = useState<BannerLinkType>("none")
  const [linkTargetInput, setLinkTargetInput] = useState("")
  const [sortInput, setSortInput] = useState("0")
  const [active, setActive] = useState(true)
  const [startInput, setStartInput] = useState("")
  const [endInput, setEndInput] = useState("")
  const [dialogError, setDialogError] = useState<string | undefined>(undefined)
  const [listError, setListError] = useState<string | undefined>(undefined)

  const bannersQuery = useQuery({
    queryKey: ["operator", "content", "banners"],
    queryFn: async () => expectData(await api.GET("/platform/banners"))
  })

  const saveMutation = useMutation({
    mutationFn: async (variables: BannerVariables) => {
      const body = {
        title: variables.title,
        imageUrl: variables.imageUrl,
        linkType: variables.linkType,
        linkTarget: variables.linkTarget,
        sort: variables.sort,
        active: variables.active,
        startAtMs: variables.startAtMs,
        endAtMs: variables.endAtMs
      }
      if (variables.id === undefined) {
        return expectData(await api.POST("/platform/banners", { body }))
      }
      return expectData(
        await api.PUT("/platform/banners/{id}", {
          params: { path: { id: variables.id } },
          body
        })
      )
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["operator", "content", "banners"] })
      setDialog(undefined)
      setDialogError(undefined)
    },
    onError: (error) => setDialogError(operatorErrorMessageOf(error))
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) =>
      expectData(await api.DELETE("/platform/banners/{id}", { params: { path: { id } } })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["operator", "content", "banners"] })
      setListError(undefined)
    },
    onError: (error) => setListError(operatorErrorMessageOf(error))
  })

  const banners = bannersQuery.data?.banners ?? []

  const openCreate = () => {
    setDialog({ kind: "create" })
    setTitleInput("")
    setImageInput("")
    setLinkType("none")
    setLinkTargetInput("")
    setSortInput("0")
    setActive(true)
    setStartInput("")
    setEndInput("")
    setDialogError(undefined)
    setListError(undefined)
  }

  const openEdit = (banner: PlatformBanner) => {
    setDialog({ kind: "edit", banner })
    setTitleInput(banner.title)
    setImageInput(banner.imageUrl)
    setLinkType(banner.linkType)
    setLinkTargetInput(banner.linkTarget ?? "")
    setSortInput(String(banner.sort))
    setActive(banner.active)
    setStartInput(toDateTimeLocal(banner.startAtMs))
    setEndInput(toDateTimeLocal(banner.endAtMs))
    setDialogError(undefined)
    setListError(undefined)
  }

  const closeDialog = () => {
    if (saveMutation.isPending) return
    setDialog(undefined)
    setDialogError(undefined)
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (dialog === undefined) return
    setDialogError(undefined)
    const trimmedTitle = titleInput.trim()
    const trimmedImage = imageInput.trim()
    const trimmedTarget = linkTargetInput.trim()
    const sort = parseSortInput(sortInput)
    if (trimmedTitle === "") {
      setDialogError("请填写 Banner 标题。")
      return
    }
    if (trimmedImage === "") {
      setDialogError("请填写图片地址。")
      return
    }
    if (linkType !== "none" && trimmedTarget === "") {
      setDialogError("请填写跳转目标，或将跳转类型设为无跳转。")
      return
    }
    if (sort === undefined) {
      setDialogError("排序需为非负整数。")
      return
    }
    const timeWindow = resolveTimeWindow(startInput, endInput)
    if (!timeWindow.ok) {
      setDialogError(timeWindow.message)
      return
    }
    saveMutation.mutate({
      id: dialog.kind === "edit" ? dialog.banner.id : undefined,
      title: trimmedTitle,
      imageUrl: trimmedImage,
      linkType,
      linkTarget: linkType === "none" ? null : trimmedTarget,
      sort,
      active,
      startAtMs: timeWindow.startAtMs,
      endAtMs: timeWindow.endAtMs
    })
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Banner 轮播</h2>
          <p className="text-xs text-muted-foreground">配置首页轮播图、跳转类型与展示时间窗口。</p>
        </div>
        <Button
          type="button"
          data-testid="banner-add-button"
          disabled={!canManage}
          onClick={openCreate}
        >
          <Plus className="size-4" strokeWidth={1.7} />
          新增 Banner
        </Button>
      </div>

      {listError === undefined ? null : (
        <Alert tone="error" data-testid="content-error">
          {listError}
        </Alert>
      )}

      {bannersQuery.isLoading ? (
        <LoadingState label="加载 Banner 列表…" />
      ) : bannersQuery.isError ? (
        <ErrorState
          message={operatorErrorMessageOf(bannersQuery.error)}
          onRetry={() => void bannersQuery.refetch()}
        />
      ) : banners.length === 0 ? (
        <EmptyState title="暂无 Banner" description="点击「新增 Banner」创建首页轮播。" />
      ) : (
        <div className="flex flex-col gap-3">
          {banners.map((banner) => {
            const status = activeStatus(banner.active)
            const deleting =
              deleteMutation.isPending && deleteMutation.variables === banner.id
            return (
              <Card key={banner.id} data-testid="banner-row" data-banner-id={banner.id}>
                <CardContent className="flex flex-wrap items-start gap-4">
                  <BannerThumb src={banner.imageUrl} alt={banner.title} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-foreground">{banner.title}</p>
                      <Badge variant={contentStatusTone[status]}>
                        {contentStatusLabels[status]}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs break-all text-muted-foreground">
                      {banner.imageUrl}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>
                        跳转：{bannerLinkTypeLabels[banner.linkType]}
                        {banner.linkTarget === null || banner.linkTarget === ""
                          ? ""
                          : ` · ${banner.linkTarget}`}
                      </span>
                      <span>排序：{banner.sort}</span>
                      <span>展示时间：{formatWindow(banner.startAtMs, banner.endAtMs)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="banner-edit-button"
                      disabled={!canManage}
                      onClick={() => openEdit(banner)}
                    >
                      <Pencil className="size-3.5" strokeWidth={1.7} />
                      编辑
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      data-testid="banner-delete-button"
                      disabled={!canManage || deleting}
                      onClick={() => {
                        setListError(undefined)
                        deleteMutation.mutate(banner.id)
                      }}
                    >
                      <Trash2 className="size-3.5" strokeWidth={1.7} />
                      删除
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <Dialog
        open={dialog !== undefined}
        onOpenChange={(open) => {
          if (!open) closeDialog()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dialog?.kind === "edit" ? "编辑 Banner" : "新增 Banner"}</DialogTitle>
            <DialogDescription>
              配置轮播图地址、跳转方式、排序、启用状态与展示时间窗口。
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
            <Field label="标题" htmlFor="banner-title">
              <Input
                id="banner-title"
                data-testid="banner-title-input"
                placeholder="例如：春季新品上市"
                value={titleInput}
                disabled={saveMutation.isPending}
                onChange={(event) => setTitleInput(event.target.value)}
              />
            </Field>
            <Field label="图片地址" htmlFor="banner-image" hint="填写可访问的图片 URL。">
              <Input
                id="banner-image"
                data-testid="banner-image-input"
                placeholder="https://example.com/banner.png"
                value={imageInput}
                disabled={saveMutation.isPending}
                onChange={(event) => setImageInput(event.target.value)}
              />
            </Field>
            <Field label="跳转类型" htmlFor="banner-link-type">
              <Select
                id="banner-link-type"
                data-testid="banner-link-type-select"
                value={linkType}
                disabled={saveMutation.isPending}
                onChange={(event) => {
                  const next = LINK_TYPE_OPTIONS.find(
                    (option) => option.value === event.target.value
                  )
                  if (next !== undefined) setLinkType(next.value)
                }}
              >
                {LINK_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="跳转目标"
              htmlFor="banner-link-target"
              hint={
                linkType === "none"
                  ? "无跳转时无需填写。"
                  : "填写类目 ID、商品 ID、店铺 ID 或搜索关键词。"
              }
            >
              <Input
                id="banner-link-target"
                data-testid="banner-link-target-input"
                placeholder={linkType === "none" ? "无需填写" : "填写跳转目标"}
                value={linkTargetInput}
                disabled={saveMutation.isPending || linkType === "none"}
                onChange={(event) => setLinkTargetInput(event.target.value)}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="排序" htmlFor="banner-sort" hint="数值越小越靠前。">
                <Input
                  id="banner-sort"
                  type="number"
                  min={0}
                  step={1}
                  data-testid="banner-sort-input"
                  value={sortInput}
                  disabled={saveMutation.isPending}
                  onChange={(event) => setSortInput(event.target.value)}
                />
              </Field>
              <div className="flex items-end pb-2">
                <label
                  htmlFor="banner-active"
                  className="flex items-center gap-2 text-sm select-none"
                >
                  <input
                    id="banner-active"
                    type="checkbox"
                    data-testid="banner-active-checkbox"
                    className="size-4 accent-primary"
                    checked={active}
                    disabled={saveMutation.isPending}
                    onChange={(event) => setActive(event.target.checked)}
                  />
                  <span>启用</span>
                </label>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="开始时间（可选）" htmlFor="banner-start" hint="留空表示立即生效。">
                <Input
                  id="banner-start"
                  type="datetime-local"
                  data-testid="banner-start-input"
                  value={startInput}
                  disabled={saveMutation.isPending}
                  onChange={(event) => setStartInput(event.target.value)}
                />
              </Field>
              <Field label="结束时间（可选）" htmlFor="banner-end" hint="留空表示长期展示。">
                <Input
                  id="banner-end"
                  type="datetime-local"
                  data-testid="banner-end-input"
                  value={endInput}
                  disabled={saveMutation.isPending}
                  onChange={(event) => setEndInput(event.target.value)}
                />
              </Field>
            </div>
            {dialogError === undefined ? null : (
              <Alert tone="error" data-testid="banner-error">
                {dialogError}
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={saveMutation.isPending}
                onClick={closeDialog}
              >
                取消
              </Button>
              <Button
                type="submit"
                data-testid="banner-save-button"
                disabled={saveMutation.isPending || !canManage}
              >
                {saveMutation.isPending ? "保存中…" : "保存"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  )
}

type RecommendationDialogState =
  | { readonly kind: "create" }
  | { readonly kind: "edit"; readonly entry: PlatformRecommendationSlot }

type RecommendationVariables = {
  readonly id: string | undefined
  readonly key: string
  readonly title: string
  readonly sort: number
  readonly active: boolean
  readonly productIds: string[]
}

const RecommendationsTab = ({ canManage }: { readonly canManage: boolean }) => {
  const queryClient = useQueryClient()
  const [dialog, setDialog] = useState<RecommendationDialogState | undefined>(undefined)
  const [keyInput, setKeyInput] = useState("")
  const [titleInput, setTitleInput] = useState("")
  const [sortInput, setSortInput] = useState("0")
  const [active, setActive] = useState(true)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [dialogError, setDialogError] = useState<string | undefined>(undefined)
  const [listError, setListError] = useState<string | undefined>(undefined)

  const slotsQuery = useQuery({
    queryKey: ["operator", "content", "recommendations"],
    queryFn: async () => expectData(await api.GET("/platform/recommendation-slots"))
  })

  const productsQuery = useQuery({
    queryKey: ["operator", "content", "approved-products"],
    queryFn: fetchApprovedProducts
  })

  const saveMutation = useMutation({
    mutationFn: async (variables: RecommendationVariables) => {
      const body = {
        key: variables.key,
        title: variables.title,
        sort: variables.sort,
        active: variables.active,
        productIds: variables.productIds
      }
      if (variables.id === undefined) {
        return expectData(await api.POST("/platform/recommendation-slots", { body }))
      }
      return expectData(
        await api.PUT("/platform/recommendation-slots/{id}", {
          params: { path: { id: variables.id } },
          body
        })
      )
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["operator", "content", "recommendations"] })
      setDialog(undefined)
      setDialogError(undefined)
    },
    onError: (error) => setDialogError(operatorErrorMessageOf(error))
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) =>
      expectData(
        await api.DELETE("/platform/recommendation-slots/{id}", { params: { path: { id } } })
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["operator", "content", "recommendations"] })
      setListError(undefined)
    },
    onError: (error) => setListError(operatorErrorMessageOf(error))
  })

  const entries = slotsQuery.data?.slots ?? []
  const products = productsQuery.data ?? []
  const titles = new Map(products.map((product) => [product.id, product.title]))

  const openCreate = () => {
    setDialog({ kind: "create" })
    setKeyInput("")
    setTitleInput("")
    setSortInput("0")
    setActive(true)
    setSelectedIds([])
    setDialogError(undefined)
    setListError(undefined)
  }

  const openEdit = (entry: PlatformRecommendationSlot) => {
    setDialog({ kind: "edit", entry })
    setKeyInput(entry.slot.key)
    setTitleInput(entry.slot.title)
    setSortInput(String(entry.slot.sort))
    setActive(entry.slot.active)
    setSelectedIds(
      entry.items
        .slice()
        .sort((a, b) => a.sort - b.sort)
        .map((item) => item.productId)
    )
    setDialogError(undefined)
    setListError(undefined)
  }

  const closeDialog = () => {
    if (saveMutation.isPending) return
    setDialog(undefined)
    setDialogError(undefined)
  }

  const toggleProduct = (id: string) => {
    setSelectedIds((previous) =>
      previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id]
    )
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (dialog === undefined) return
    setDialogError(undefined)
    const trimmedKey = keyInput.trim()
    const trimmedTitle = titleInput.trim()
    const sort = parseSortInput(sortInput)
    if (trimmedKey === "") {
      setDialogError("请填写推荐位标识。")
      return
    }
    if (trimmedTitle === "") {
      setDialogError("请填写推荐位标题。")
      return
    }
    if (sort === undefined) {
      setDialogError("排序需为非负整数。")
      return
    }
    saveMutation.mutate({
      id: dialog.kind === "edit" ? dialog.entry.slot.id : undefined,
      key: trimmedKey,
      title: trimmedTitle,
      sort,
      active,
      productIds: selectedIds
    })
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">推荐位</h2>
          <p className="text-xs text-muted-foreground">维护首页推荐位及其关联的已审核商品。</p>
        </div>
        <Button
          type="button"
          data-testid="recommendation-add-button"
          disabled={!canManage}
          onClick={openCreate}
        >
          <Plus className="size-4" strokeWidth={1.7} />
          新增推荐位
        </Button>
      </div>

      {listError === undefined ? null : (
        <Alert tone="error" data-testid="content-error">
          {listError}
        </Alert>
      )}

      {slotsQuery.isLoading ? (
        <LoadingState label="加载推荐位…" />
      ) : slotsQuery.isError ? (
        <ErrorState
          message={operatorErrorMessageOf(slotsQuery.error)}
          onRetry={() => void slotsQuery.refetch()}
        />
      ) : entries.length === 0 ? (
        <EmptyState title="暂无推荐位" description="点击「新增推荐位」创建首页推荐位。" />
      ) : (
        <div className="flex flex-col gap-3">
          {entries.map((entry) => {
            const status = activeStatus(entry.slot.active)
            const deleting =
              deleteMutation.isPending && deleteMutation.variables === entry.slot.id
            const associatedIds = entry.items
              .slice()
              .sort((a, b) => a.sort - b.sort)
              .map((item) => item.productId)
            return (
              <Card
                key={entry.slot.id}
                data-testid="recommendation-row"
                data-slot-id={entry.slot.id}
              >
                <CardContent className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-foreground">{entry.slot.title}</p>
                      <Badge variant="outline" className="font-mono">
                        {entry.slot.key}
                      </Badge>
                      <Badge variant={contentStatusTone[status]}>
                        {contentStatusLabels[status]}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      排序 {entry.slot.sort} · 关联商品 {entry.items.length} 个
                    </p>
                    <div className="mt-2">
                      <ProductChips ids={associatedIds} titles={titles} />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="recommendation-edit-button"
                      disabled={!canManage}
                      onClick={() => openEdit(entry)}
                    >
                      <Pencil className="size-3.5" strokeWidth={1.7} />
                      编辑
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      data-testid="recommendation-delete-button"
                      disabled={!canManage || deleting}
                      onClick={() => {
                        setListError(undefined)
                        deleteMutation.mutate(entry.slot.id)
                      }}
                    >
                      <Trash2 className="size-3.5" strokeWidth={1.7} />
                      删除
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <Dialog
        open={dialog !== undefined}
        onOpenChange={(open) => {
          if (!open) closeDialog()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dialog?.kind === "edit" ? "编辑推荐位" : "新增推荐位"}</DialogTitle>
            <DialogDescription>
              配置推荐位标识、标题、排序、启用状态与关联商品；商品仅可来自已审核通过列表。
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
            <Field label="推荐位标识" htmlFor="recommendation-key" hint="全局唯一，例如 home_hot。">
              <Input
                id="recommendation-key"
                data-testid="recommendation-key-input"
                placeholder="例如：home_hot"
                value={keyInput}
                disabled={saveMutation.isPending}
                onChange={(event) => setKeyInput(event.target.value)}
              />
            </Field>
            <Field label="推荐位标题" htmlFor="recommendation-title">
              <Input
                id="recommendation-title"
                data-testid="recommendation-title-input"
                placeholder="例如：热销推荐"
                value={titleInput}
                disabled={saveMutation.isPending}
                onChange={(event) => setTitleInput(event.target.value)}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="排序" htmlFor="recommendation-sort" hint="数值越小越靠前。">
                <Input
                  id="recommendation-sort"
                  type="number"
                  min={0}
                  step={1}
                  data-testid="recommendation-sort-input"
                  value={sortInput}
                  disabled={saveMutation.isPending}
                  onChange={(event) => setSortInput(event.target.value)}
                />
              </Field>
              <div className="flex items-end pb-2">
                <label
                  htmlFor="recommendation-active"
                  className="flex items-center gap-2 text-sm select-none"
                >
                  <input
                    id="recommendation-active"
                    type="checkbox"
                    data-testid="recommendation-active-checkbox"
                    className="size-4 accent-primary"
                    checked={active}
                    disabled={saveMutation.isPending}
                    onChange={(event) => setActive(event.target.checked)}
                  />
                  <span>启用</span>
                </label>
              </div>
            </div>
            <ProductPicker
              products={products}
              isLoading={productsQuery.isLoading}
              errorMessage={
                productsQuery.isError ? operatorErrorMessageOf(productsQuery.error) : undefined
              }
              onRetry={() => void productsQuery.refetch()}
              selectedIds={selectedIds}
              onToggle={toggleProduct}
              optionTestId="recommendation-product-option"
              disabled={saveMutation.isPending}
            />
            {dialogError === undefined ? null : (
              <Alert tone="error" data-testid="content-error">
                {dialogError}
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={saveMutation.isPending}
                onClick={closeDialog}
              >
                取消
              </Button>
              <Button
                type="submit"
                data-testid="recommendation-save-button"
                disabled={saveMutation.isPending || !canManage}
              >
                {saveMutation.isPending ? "保存中…" : "保存"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  )
}

type ActivityDialogState =
  | { readonly kind: "create" }
  | { readonly kind: "edit"; readonly entry: PlatformActivitySection }

type ActivityVariables = {
  readonly id: string | undefined
  readonly title: string
  readonly tag: string
  readonly description: string
  readonly sort: number
  readonly active: boolean
  readonly startAtMs: number | null
  readonly endAtMs: number | null
  readonly productIds: string[]
}

const ActivitiesTab = ({ canManage }: { readonly canManage: boolean }) => {
  const queryClient = useQueryClient()
  const [dialog, setDialog] = useState<ActivityDialogState | undefined>(undefined)
  const [titleInput, setTitleInput] = useState("")
  const [tagInput, setTagInput] = useState("")
  const [descriptionInput, setDescriptionInput] = useState("")
  const [sortInput, setSortInput] = useState("0")
  const [active, setActive] = useState(true)
  const [startInput, setStartInput] = useState("")
  const [endInput, setEndInput] = useState("")
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [dialogError, setDialogError] = useState<string | undefined>(undefined)
  const [listError, setListError] = useState<string | undefined>(undefined)

  const sectionsQuery = useQuery({
    queryKey: ["operator", "content", "activities"],
    queryFn: async () => expectData(await api.GET("/platform/activity-sections"))
  })

  const productsQuery = useQuery({
    queryKey: ["operator", "content", "approved-products"],
    queryFn: fetchApprovedProducts
  })

  const saveMutation = useMutation({
    mutationFn: async (variables: ActivityVariables) => {
      const body = {
        title: variables.title,
        tag: variables.tag,
        description: variables.description,
        sort: variables.sort,
        active: variables.active,
        startAtMs: variables.startAtMs,
        endAtMs: variables.endAtMs,
        productIds: variables.productIds
      }
      if (variables.id === undefined) {
        return expectData(await api.POST("/platform/activity-sections", { body }))
      }
      return expectData(
        await api.PUT("/platform/activity-sections/{id}", {
          params: { path: { id: variables.id } },
          body
        })
      )
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["operator", "content", "activities"] })
      setDialog(undefined)
      setDialogError(undefined)
    },
    onError: (error) => setDialogError(operatorErrorMessageOf(error))
  })

  const deleteMutation = useMutation({
    mutationFn: async (id: string) =>
      expectData(
        await api.DELETE("/platform/activity-sections/{id}", { params: { path: { id } } })
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["operator", "content", "activities"] })
      setListError(undefined)
    },
    onError: (error) => setListError(operatorErrorMessageOf(error))
  })

  const entries = sectionsQuery.data?.sections ?? []
  const products = productsQuery.data ?? []
  const titles = new Map(products.map((product) => [product.id, product.title]))

  const openCreate = () => {
    setDialog({ kind: "create" })
    setTitleInput("")
    setTagInput("")
    setDescriptionInput("")
    setSortInput("0")
    setActive(true)
    setStartInput("")
    setEndInput("")
    setSelectedIds([])
    setDialogError(undefined)
    setListError(undefined)
  }

  const openEdit = (entry: PlatformActivitySection) => {
    setDialog({ kind: "edit", entry })
    setTitleInput(entry.section.title)
    setTagInput(entry.section.tag)
    setDescriptionInput(entry.section.description)
    setSortInput(String(entry.section.sort))
    setActive(entry.section.active)
    setStartInput(toDateTimeLocal(entry.section.startAtMs))
    setEndInput(toDateTimeLocal(entry.section.endAtMs))
    setSelectedIds(
      entry.items
        .slice()
        .sort((a, b) => a.sort - b.sort)
        .map((item) => item.productId)
    )
    setDialogError(undefined)
    setListError(undefined)
  }

  const closeDialog = () => {
    if (saveMutation.isPending) return
    setDialog(undefined)
    setDialogError(undefined)
  }

  const toggleProduct = (id: string) => {
    setSelectedIds((previous) =>
      previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id]
    )
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (dialog === undefined) return
    setDialogError(undefined)
    const trimmedTitle = titleInput.trim()
    const trimmedTag = tagInput.trim()
    const trimmedDescription = descriptionInput.trim()
    const sort = parseSortInput(sortInput)
    if (trimmedTitle === "") {
      setDialogError("请填写活动标题。")
      return
    }
    if (sort === undefined) {
      setDialogError("排序需为非负整数。")
      return
    }
    const timeWindow = resolveTimeWindow(startInput, endInput)
    if (!timeWindow.ok) {
      setDialogError(timeWindow.message)
      return
    }
    saveMutation.mutate({
      id: dialog.kind === "edit" ? dialog.entry.section.id : undefined,
      title: trimmedTitle,
      tag: trimmedTag,
      description: trimmedDescription,
      sort,
      active,
      startAtMs: timeWindow.startAtMs,
      endAtMs: timeWindow.endAtMs,
      productIds: selectedIds
    })
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">活动专区</h2>
          <p className="text-xs text-muted-foreground">维护活动专区信息、时间窗口与关联的已审核商品。</p>
        </div>
        <Button
          type="button"
          data-testid="activity-add-button"
          disabled={!canManage}
          onClick={openCreate}
        >
          <Plus className="size-4" strokeWidth={1.7} />
          新增活动专区
        </Button>
      </div>

      {listError === undefined ? null : (
        <Alert tone="error" data-testid="content-error">
          {listError}
        </Alert>
      )}

      {sectionsQuery.isLoading ? (
        <LoadingState label="加载活动专区…" />
      ) : sectionsQuery.isError ? (
        <ErrorState
          message={operatorErrorMessageOf(sectionsQuery.error)}
          onRetry={() => void sectionsQuery.refetch()}
        />
      ) : entries.length === 0 ? (
        <EmptyState title="暂无活动专区" description="点击「新增活动专区」创建活动专区。" />
      ) : (
        <div className="flex flex-col gap-3">
          {entries.map((entry) => {
            const status = activeStatus(entry.section.active)
            const deleting =
              deleteMutation.isPending && deleteMutation.variables === entry.section.id
            const associatedIds = entry.items
              .slice()
              .sort((a, b) => a.sort - b.sort)
              .map((item) => item.productId)
            return (
              <Card
                key={entry.section.id}
                data-testid="activity-row"
                data-section-id={entry.section.id}
              >
                <CardContent className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium text-foreground">{entry.section.title}</p>
                      {entry.section.tag === "" ? null : (
                        <Badge variant="outline">{entry.section.tag}</Badge>
                      )}
                      <Badge variant={contentStatusTone[status]}>
                        {contentStatusLabels[status]}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {entry.section.description === ""
                        ? "暂无活动描述"
                        : entry.section.description}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>排序：{entry.section.sort}</span>
                      <span>
                        活动时间：
                        {formatWindow(entry.section.startAtMs, entry.section.endAtMs)}
                      </span>
                    </div>
                    <div className="mt-2">
                      <ProductChips ids={associatedIds} titles={titles} />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="activity-edit-button"
                      disabled={!canManage}
                      onClick={() => openEdit(entry)}
                    >
                      <Pencil className="size-3.5" strokeWidth={1.7} />
                      编辑
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      data-testid="activity-delete-button"
                      disabled={!canManage || deleting}
                      onClick={() => {
                        setListError(undefined)
                        deleteMutation.mutate(entry.section.id)
                      }}
                    >
                      <Trash2 className="size-3.5" strokeWidth={1.7} />
                      删除
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <Dialog
        open={dialog !== undefined}
        onOpenChange={(open) => {
          if (!open) closeDialog()
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dialog?.kind === "edit" ? "编辑活动专区" : "新增活动专区"}</DialogTitle>
            <DialogDescription>
              配置活动标题、标签、描述、排序、启用状态、活动时间与关联的已审核商品。
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
            <Field label="活动标题" htmlFor="activity-title">
              <Input
                id="activity-title"
                data-testid="activity-title-input"
                placeholder="例如：夏日冰饮节"
                value={titleInput}
                disabled={saveMutation.isPending}
                onChange={(event) => setTitleInput(event.target.value)}
              />
            </Field>
            <Field label="活动标签" htmlFor="activity-tag" hint="用于前台活动卡片角标，例如：限时。">
              <Input
                id="activity-tag"
                data-testid="activity-tag-input"
                placeholder="例如：限时特惠"
                value={tagInput}
                disabled={saveMutation.isPending}
                onChange={(event) => setTagInput(event.target.value)}
              />
            </Field>
            <Field label="活动描述" htmlFor="activity-description">
              <Textarea
                id="activity-description"
                data-testid="activity-description-input"
                placeholder="简要描述活动内容"
                value={descriptionInput}
                disabled={saveMutation.isPending}
                onChange={(event) => setDescriptionInput(event.target.value)}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="排序" htmlFor="activity-sort" hint="数值越小越靠前。">
                <Input
                  id="activity-sort"
                  type="number"
                  min={0}
                  step={1}
                  data-testid="activity-sort-input"
                  value={sortInput}
                  disabled={saveMutation.isPending}
                  onChange={(event) => setSortInput(event.target.value)}
                />
              </Field>
              <div className="flex items-end pb-2">
                <label
                  htmlFor="activity-active"
                  className="flex items-center gap-2 text-sm select-none"
                >
                  <input
                    id="activity-active"
                    type="checkbox"
                    data-testid="activity-active-checkbox"
                    className="size-4 accent-primary"
                    checked={active}
                    disabled={saveMutation.isPending}
                    onChange={(event) => setActive(event.target.checked)}
                  />
                  <span>启用</span>
                </label>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="开始时间（可选）" htmlFor="activity-start" hint="留空表示立即生效。">
                <Input
                  id="activity-start"
                  type="datetime-local"
                  data-testid="activity-start-input"
                  value={startInput}
                  disabled={saveMutation.isPending}
                  onChange={(event) => setStartInput(event.target.value)}
                />
              </Field>
              <Field label="结束时间（可选）" htmlFor="activity-end" hint="留空表示长期展示。">
                <Input
                  id="activity-end"
                  type="datetime-local"
                  data-testid="activity-end-input"
                  value={endInput}
                  disabled={saveMutation.isPending}
                  onChange={(event) => setEndInput(event.target.value)}
                />
              </Field>
            </div>
            <ProductPicker
              products={products}
              isLoading={productsQuery.isLoading}
              errorMessage={
                productsQuery.isError ? operatorErrorMessageOf(productsQuery.error) : undefined
              }
              onRetry={() => void productsQuery.refetch()}
              selectedIds={selectedIds}
              onToggle={toggleProduct}
              optionTestId="activity-product-option"
              disabled={saveMutation.isPending}
            />
            {dialogError === undefined ? null : (
              <Alert tone="error" data-testid="content-error">
                {dialogError}
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={saveMutation.isPending}
                onClick={closeDialog}
              >
                取消
              </Button>
              <Button
                type="submit"
                data-testid="activity-save-button"
                disabled={saveMutation.isPending || !canManage}
              >
                {saveMutation.isPending ? "保存中…" : "保存"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  )
}

export const ContentPage = () => {
  const { session } = useSession()
  const canManage = session?.actor.roles.includes("platform_admin") ?? false
  const [tab, setTab] = useState<ContentTab>("banners")

  return (
    <div data-testid="content-page" className="flex flex-col gap-4">
      <PageHeader
        title="运营位管理"
        description="维护首页轮播 Banner、推荐位与活动专区，并关联已审核通过的商品。"
      />
      {canManage ? null : (
        <Alert tone="info">仅平台管理员可操作：当前账号为只读权限，无法新增、编辑或删除运营位。</Alert>
      )}
      <div
        role="tablist"
        aria-label="运营位分类"
        className="flex flex-wrap gap-1 rounded-lg border border-border bg-muted/40 p-1"
      >
        {TABS.map((item) => {
          const selected = item.id === tab
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={selected}
              data-testid={`content-tab-${item.id}`}
              className={
                selected
                  ? "rounded-md bg-background px-3 py-1.5 text-sm font-medium text-foreground shadow-xs"
                  : "rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-background/60 hover:text-foreground"
              }
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          )
        })}
      </div>
      {tab === "banners" ? (
        <BannersTab canManage={canManage} />
      ) : tab === "recommendations" ? (
        <RecommendationsTab canManage={canManage} />
      ) : (
        <ActivitiesTab canManage={canManage} />
      )}
    </div>
  )
}
