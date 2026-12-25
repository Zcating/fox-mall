import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ArrowRight, Download, Loader2, Printer, Search } from "lucide-react"
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsList,
  TabsTrigger,
  cn,
  expectData,
  useSession,
  useToast,
  type BadgeProps,
  type CollabItem,
  type CollabView
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { exportMerchantCsv } from "@/lib/download"
import { localizeTenantError } from "@/lib/error-text"

const COLLAB_QUERY_KEY = ["merchant", "collab"] as const

const KPI_ACCENTS = [
  "bg-linear-to-b from-blue-500 to-blue-600",
  "bg-linear-to-b from-teal-500 to-teal-600",
  "bg-linear-to-b from-amber-500 to-orange-500",
  "bg-linear-to-b from-violet-500 to-purple-600"
]

type BadgeTone = NonNullable<BadgeProps["variant"]>
type CollabFilter = "all" | "mine" | "overdue" | "done"

const COLLAB_FILTERS: ReadonlyArray<{ readonly value: CollabFilter; readonly label: string }> = [
  { value: "all", label: "全部" },
  { value: "mine", label: "待我处理" },
  { value: "overdue", label: "卡点超时" },
  { value: "done", label: "已闭环" }
]

const collabStatusTone = (status: string): BadgeTone => {
  if (status === "已闭环") return "success"
  if (status === "待审核") return "warning"
  if (status === "进行中") return "info"
  if (status === "退货质检") return "info"
  return "secondary"
}

interface KpiItem {
  readonly label: string
  readonly value: string
  readonly desc: string
}

const KpiCards = ({ metrics }: { readonly metrics: ReadonlyArray<KpiItem> }) => (
  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
    {metrics.map((metric, index) => (
      <Card key={`${metric.label}-${index}`} className="relative overflow-hidden">
        <span
          aria-hidden="true"
          className={cn("absolute inset-y-0 left-0 w-[3px]", KPI_ACCENTS[index % KPI_ACCENTS.length] ?? "bg-primary")}
        />
        <CardContent className="px-4 py-3.5">
          <p className="text-xs text-muted-foreground">{metric.label}</p>
          <p className="mt-1.5 text-2xl leading-tight font-bold tracking-tight tabular-nums text-foreground">
            {metric.value}
          </p>
          <p className="mt-1 text-[11.5px] leading-snug text-muted-foreground">{metric.desc}</p>
        </CardContent>
      </Card>
    ))}
  </div>
)

interface CollabDraft {
  readonly docNo: string
  readonly type: string
  readonly chain: string
  readonly currentNode: string
  readonly nextNode: string
  readonly owner: string
}

const EMPTY_COLLAB_DRAFT: CollabDraft = {
  docNo: "",
  type: "",
  chain: "",
  currentNode: "",
  nextNode: "",
  owner: ""
}

const validateCollabDraft = (draft: CollabDraft): string | undefined => {
  if (draft.docNo.trim().length === 0) return "请填写单据号。"
  if (draft.type.trim().length === 0) return "请填写类型。"
  if (draft.chain.trim().length === 0) return "请填写协作链路。"
  if (draft.currentNode.trim().length === 0) return "请填写当前节点。"
  if (draft.nextNode.trim().length === 0) return "请填写下一节点。"
  if (draft.owner.trim().length === 0) return "请填写责任人。"
  return undefined
}

interface AdvanceDraft {
  readonly item: CollabItem
  readonly nextNode: string
  readonly owner: string
  readonly complete: boolean
}

export const CollabPage = () => {
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const { session } = useSession()
  const actorName = session?.actor.name ?? ""

  const [filter, setFilter] = useState<CollabFilter>("all")
  const [keyword, setKeyword] = useState("")
  const [exporting, setExporting] = useState(false)

  const [createOpen, setCreateOpen] = useState(false)
  const [createDraft, setCreateDraft] = useState<CollabDraft>(EMPTY_COLLAB_DRAFT)
  const [createError, setCreateError] = useState<string | undefined>(undefined)

  const [advanceDraft, setAdvanceDraft] = useState<AdvanceDraft | undefined>(undefined)
  const [advanceError, setAdvanceError] = useState<string | undefined>(undefined)

  const collabQuery = useQuery({
    queryKey: COLLAB_QUERY_KEY,
    queryFn: async () => expectData(await api.GET("/merchant/ops/collab"))
  })

  const createMutation = useMutation({
    mutationFn: async (draft: CollabDraft) =>
      expectData(
        await api.POST("/merchant/ops/collab", {
          body: {
            docNo: draft.docNo.trim(),
            type: draft.type.trim(),
            chain: draft.chain.trim(),
            currentNode: draft.currentNode.trim(),
            nextNode: draft.nextNode.trim(),
            owner: draft.owner.trim()
          }
        })
      )
  })

  const advanceMutation = useMutation({
    mutationFn: async (input: {
      readonly id: string
      readonly nextNode: string
      readonly owner: string
      readonly complete: boolean
    }) =>
      expectData(
        await api.POST("/merchant/ops/collab/{id}/advance", {
          params: { path: { id: input.id } },
          body: { nextNode: input.nextNode, owner: input.owner, complete: input.complete }
        })
      )
  })

  const view = collabQuery.data
  const items = view?.items ?? []
  const kpis = view?.kpis ?? []

  const isMine = (item: CollabItem): boolean => actorName.length > 0 && item.owner.includes(actorName)
  const normalizedKeyword = keyword.trim().toLowerCase()
  const matchesKeyword = (item: CollabItem): boolean =>
    normalizedKeyword.length === 0 ||
    [item.docNo, item.type, item.chain, item.currentNode, item.nextNode, item.owner, item.status].some(
      (field) => field.toLowerCase().includes(normalizedKeyword)
    )
  const matchesFilter = (item: CollabItem): boolean => {
    if (filter === "mine") return isMine(item)
    if (filter === "overdue") return item.overdue
    if (filter === "done") return item.status === "已闭环"
    return true
  }
  const filteredItems = items.filter((item) => matchesFilter(item) && matchesKeyword(item))
  const counts: Readonly<Record<CollabFilter, number>> = {
    all: items.length,
    mine: items.filter(isMine).length,
    overdue: items.filter((item) => item.overdue).length,
    done: items.filter((item) => item.status === "已闭环").length
  }
  const hasActiveFilter = filter !== "all" || normalizedKeyword.length > 0

  const clearFilters = () => {
    setFilter("all")
    setKeyword("")
  }

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const data = await exportMerchantCsv("collab")
      toast({ title: "已导出协作在途清单", description: data.filename, tone: "success" })
    } catch (error) {
      toast({ title: "导出失败", description: localizeTenantError(error), tone: "error" })
    } finally {
      setExporting(false)
    }
  }

  const openCreate = () => {
    setCreateDraft(EMPTY_COLLAB_DRAFT)
    setCreateError(undefined)
    setCreateOpen(true)
  }

  const closeCreate = () => {
    if (createMutation.isPending) return
    setCreateOpen(false)
    setCreateError(undefined)
  }

  const updateCreateDraft = (key: keyof CollabDraft, value: string) => {
    setCreateDraft((prev) => ({ ...prev, [key]: value }))
    setCreateError(undefined)
  }

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (createMutation.isPending) return
    const validation = validateCollabDraft(createDraft)
    if (validation !== undefined) {
      setCreateError(validation)
      return
    }
    try {
      const created = await createMutation.mutateAsync(createDraft)
      queryClient.setQueryData<CollabView>(COLLAB_QUERY_KEY, (prev) =>
        prev === undefined ? prev : { ...prev, items: [...prev.items, created] }
      )
      void queryClient.invalidateQueries({ queryKey: COLLAB_QUERY_KEY })
      setCreateOpen(false)
      setCreateError(undefined)
      setFilter("all")
      setKeyword("")
      toast({
        title: "协作单据已创建",
        description: `${created.docNo} 已进入「${created.currentNode}」，责任人 ${created.owner}。`,
        tone: "success"
      })
    } catch (error) {
      setCreateError(localizeTenantError(error))
    }
  }

  const openAdvance = (item: CollabItem) => {
    setAdvanceDraft({ item, nextNode: item.nextNode, owner: item.owner, complete: false })
    setAdvanceError(undefined)
  }

  const closeAdvance = () => {
    if (advanceMutation.isPending) return
    setAdvanceDraft(undefined)
    setAdvanceError(undefined)
  }

  const handleAdvanceSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (advanceDraft === undefined || advanceMutation.isPending) return
    const nextNode = advanceDraft.nextNode.trim()
    const owner = advanceDraft.owner.trim()
    if (nextNode.length === 0) {
      setAdvanceError("请填写下一节点。")
      return
    }
    if (owner.length === 0) {
      setAdvanceError("请填写责任人。")
      return
    }
    try {
      const updated = await advanceMutation.mutateAsync({
        id: advanceDraft.item.id,
        nextNode,
        owner,
        complete: advanceDraft.complete
      })
      queryClient.setQueryData<CollabView>(COLLAB_QUERY_KEY, (prev) =>
        prev === undefined
          ? prev
          : { ...prev, items: prev.items.map((item) => (item.id === updated.id ? updated : item)) }
      )
      void queryClient.invalidateQueries({ queryKey: COLLAB_QUERY_KEY })
      setAdvanceDraft(undefined)
      setAdvanceError(undefined)
      toast({
        title: updated.status === "已闭环" ? "协作单据已闭环" : "协作单据已推进",
        description: `${updated.docNo} 当前节点更新为「${updated.currentNode}」，责任人 ${updated.owner}。`,
        tone: "success"
      })
    } catch (error) {
      setAdvanceError(localizeTenantError(error))
    }
  }

  return (
    <div data-testid="page-collab" className="flex flex-col gap-5">
      <PageHeader
        title="协作看板"
        description="跨部门在途单据统一视图 · 当前节点、下一环节、责任人与停留时长一目了然，卡点超时自动标红"
        actions={
          <>
            <Button type="button" variant="outline" data-testid="print-page" onClick={() => window.print()}>
              <Printer className="size-4" strokeWidth={1.7} />
              打印
            </Button>
            <span data-testid="collab-export" className="inline-flex">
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
                导出清单
              </Button>
            </span>
            <Button type="button" data-testid="collab-create" onClick={openCreate}>
              ＋ 新建协作
            </Button>
          </>
        }
      />

      {collabQuery.isPending ? (
        <LoadingState label="正在加载协作看板…" />
      ) : collabQuery.isError ? (
        <ErrorState
          message={localizeTenantError(collabQuery.error)}
          onRetry={() => void collabQuery.refetch()}
        />
      ) : (
        <>
          <KpiCards metrics={kpis} />

          <Card className="overflow-hidden">
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <CardTitle>跨部门在途单据</CardTitle>
                <CardDescription className="mt-1">
                  节点推进后当前节点、下一环节与责任人实时更新；超时未流转的单据会在停留时长旁标注「逾期」
                </CardDescription>
              </div>
              <div className="relative w-full max-w-64">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                  strokeWidth={1.7}
                />
                <Input
                  value={keyword}
                  onChange={(event) => setKeyword(event.target.value)}
                  placeholder="搜索单据号 / 类型 / 责任人 / 节点"
                  aria-label="搜索协作单据"
                  data-testid="collab-search"
                  className="pl-8"
                />
              </div>
            </CardHeader>

            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3">
              <Tabs
                value={filter}
                onValueChange={(value) =>
                  setFilter(COLLAB_FILTERS.find((option) => option.value === value)?.value ?? "all")
                }
              >
                <TabsList>
                  {COLLAB_FILTERS.map((option) => (
                    <TabsTrigger key={option.value} value={option.value} data-testid={`collab-filter-${option.value}`}>
                      {option.label}
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {counts[option.value]}
                      </span>
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              <span className="text-xs text-muted-foreground tabular-nums">
                共 {filteredItems.length} 张单据
              </span>
            </div>

            {items.length === 0 ? (
              <EmptyState
                title="暂无协作单据"
                description="点击「＋ 新建协作」创建第一张跨部门协作单据，节点流转与停留时长会在此实时呈现。"
                className="m-4"
                action={
                  <Button type="button" size="sm" data-testid="collab-empty-create" onClick={openCreate}>
                    ＋ 新建协作
                  </Button>
                }
              />
            ) : filteredItems.length === 0 ? (
              <EmptyState
                title={
                  filter === "mine" && normalizedKeyword.length === 0
                    ? "暂无待我处理的单据"
                    : "没有匹配的协作单据"
                }
                description={
                  filter === "mine" && normalizedKeyword.length === 0
                    ? `当前登录人：${actorName.length > 0 ? actorName : "未知"}，没有指派给您的在途单据；可切换到「全部」查看所有跨部门在途单据。`
                    : "可切换筛选条件或清空搜索关键词后重试。"
                }
                className="m-4"
                action={
                  hasActiveFilter ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="collab-filter-clear"
                      onClick={clearFilters}
                    >
                      清除筛选
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <Table className="min-w-[1080px]">
                <TableHeader className="bg-muted/40">
                  <TableRow>
                    <TableHead>单据号</TableHead>
                    <TableHead>类型</TableHead>
                    <TableHead>协作部门链路</TableHead>
                    <TableHead>当前节点</TableHead>
                    <TableHead>下一环节</TableHead>
                    <TableHead>责任人</TableHead>
                    <TableHead>停留时长</TableHead>
                    <TableHead>状态</TableHead>
                    <TableHead>操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredItems.map((item) => {
                    const closed = item.status === "已闭环"
                    const advancing = advanceMutation.isPending && advanceMutation.variables?.id === item.id
                    return (
                      <TableRow
                        key={item.id}
                        data-testid="collab-row"
                        data-collab-id={item.id}
                        data-collab-status={item.status}
                        data-collab-overdue={item.overdue ? "true" : "false"}
                        className={cn(item.overdue && "bg-destructive/[0.04] hover:bg-destructive/[0.07]")}
                      >
                        <TableCell className="font-medium whitespace-nowrap text-foreground">
                          {item.docNo}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm text-foreground">{item.type}</TableCell>
                        <TableCell className="max-w-[220px] text-xs leading-relaxed text-muted-foreground">
                          {item.chain}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm text-foreground">
                          {item.currentNode}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                          {item.nextNode}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-sm text-foreground">{item.owner}</TableCell>
                        <TableCell className="whitespace-nowrap tabular-nums">
                          <span className="inline-flex items-center gap-1.5">
                            <span className={cn("text-sm text-foreground", item.overdue && "font-medium")}>
                              {item.stayLabel}
                            </span>
                            {item.overdue ? (
                              <Badge variant="destructive" data-testid="collab-overdue-badge">
                                逾期
                              </Badge>
                            ) : null}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Badge variant={collabStatusTone(item.status)}>{item.status}</Badge>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-0.5 whitespace-nowrap">
                            {closed ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                disabled
                                className="px-1.5 text-muted-foreground"
                                data-testid="collab-advance"
                              >
                                已闭环
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                className="px-1.5 text-primary hover:text-primary"
                                data-testid="collab-advance"
                                disabled={advanceMutation.isPending}
                                onClick={() => openAdvance(item)}
                              >
                                {advancing ? <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} /> : null}
                                推进
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              className="px-1.5 text-muted-foreground hover:text-foreground"
                              data-testid="collab-chat"
                              asChild
                            >
                              <Link to="/chat">沟通</Link>
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}

            <div className="border-t border-border px-5 py-3 text-[11.5px] leading-relaxed text-muted-foreground">
              每张单据可跳转到对应业务页与协同沟通会话；节点流转、留言与 @ 指派全程留痕，老板可在此查看全局卡点。
            </div>
          </Card>
        </>
      )}

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (open) setCreateOpen(true)
          else closeCreate()
        }}
      >
        <DialogContent
          data-testid="collab-dialog"
          className="max-h-[88vh] w-[calc(100vw-2rem)] max-w-xl overflow-y-auto"
        >
          <form className="flex flex-col gap-4" onSubmit={(event) => void handleCreateSubmit(event)}>
            <DialogHeader>
              <DialogTitle>新建协作</DialogTitle>
              <DialogDescription>
                填写单据号、协作链路与当前 / 下一节点，创建后默认状态为「进行中」，可在列表中推进流转。
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="单据号" htmlFor="collab-docno">
                <Input
                  id="collab-docno"
                  data-testid="collab-docno-input"
                  value={createDraft.docNo}
                  placeholder="例如：DD20261208012"
                  onChange={(event) => updateCreateDraft("docNo", event.target.value)}
                />
              </Field>
              <Field label="类型" htmlFor="collab-type">
                <Input
                  id="collab-type"
                  data-testid="collab-type-input"
                  value={createDraft.type}
                  placeholder="例如：订单交付"
                  onChange={(event) => updateCreateDraft("type", event.target.value)}
                />
              </Field>
              <Field
                label="协作链路"
                htmlFor="collab-chain"
                className="sm:col-span-2"
                hint="按部门流转顺序填写，例如：业务 → 仓储 → 财务"
              >
                <Input
                  id="collab-chain"
                  data-testid="collab-chain-input"
                  value={createDraft.chain}
                  placeholder="例如：业务 → 仓储 → 财务"
                  onChange={(event) => updateCreateDraft("chain", event.target.value)}
                />
              </Field>
              <Field label="当前节点" htmlFor="collab-current">
                <Input
                  id="collab-current"
                  data-testid="collab-current-input"
                  value={createDraft.currentNode}
                  placeholder="例如：待发货"
                  onChange={(event) => updateCreateDraft("currentNode", event.target.value)}
                />
              </Field>
              <Field label="下一节点" htmlFor="collab-next">
                <Input
                  id="collab-next"
                  data-testid="collab-next-input"
                  value={createDraft.nextNode}
                  placeholder="例如：仓储拣货出库"
                  onChange={(event) => updateCreateDraft("nextNode", event.target.value)}
                />
              </Field>
              <Field label="责任人" htmlFor="collab-owner" className="sm:col-span-2">
                <Input
                  id="collab-owner"
                  data-testid="collab-owner-input"
                  value={createDraft.owner}
                  placeholder="例如：仓管-张伟"
                  onChange={(event) => updateCreateDraft("owner", event.target.value)}
                />
              </Field>
            </div>
            {createError === undefined ? null : (
              <Alert tone="error" data-testid="collab-form-error">
                {createError}
              </Alert>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeCreate} disabled={createMutation.isPending}>
                取消
              </Button>
              <Button type="submit" data-testid="collab-submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                ) : null}
                {createMutation.isPending ? "创建中…" : "创建协作"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={advanceDraft !== undefined}
        onOpenChange={(open) => {
          if (!open) closeAdvance()
        }}
      >
        <DialogContent
          data-testid="collab-advance-dialog"
          className="max-h-[88vh] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto"
        >
          {advanceDraft === undefined ? null : (
            <form className="flex flex-col gap-4" onSubmit={(event) => void handleAdvanceSubmit(event)}>
              <DialogHeader>
                <DialogTitle>推进协作 · {advanceDraft.item.docNo}</DialogTitle>
                <DialogDescription>
                  当前节点「{advanceDraft.item.currentNode}」→ 下一环节「{advanceDraft.item.nextNode}
                  」，推进后当前节点与责任人将按本次填写更新。
                </DialogDescription>
              </DialogHeader>

              <div className="rounded-lg border border-border bg-muted/30 px-3.5 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-background px-2 py-1 text-xs font-medium text-foreground shadow-xs">
                    {advanceDraft.item.currentNode}
                  </span>
                  <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.7} />
                  <span className="rounded-md bg-background px-2 py-1 text-xs font-medium text-foreground shadow-xs">
                    {advanceDraft.nextNode.trim().length > 0 ? advanceDraft.nextNode.trim() : "待填写下一节点"}
                  </span>
                </div>
                <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
                  类型：{advanceDraft.item.type} · 协作链路：{advanceDraft.item.chain}
                </p>
              </div>

              <Field label="下一节点" htmlFor="collab-advance-next" hint="推进后单据的当前节点将更新为此处填写的内容">
                <Input
                  id="collab-advance-next"
                  data-testid="collab-advance-next-input"
                  value={advanceDraft.nextNode}
                  placeholder="例如：质检判定 → 财务退款"
                  onChange={(event) => {
                    const value = event.target.value
                    setAdvanceDraft((prev) => (prev === undefined ? prev : { ...prev, nextNode: value }))
                    setAdvanceError(undefined)
                  }}
                />
              </Field>
              <Field label="责任人" htmlFor="collab-advance-owner" hint="可转交给下一环节负责人">
                <Input
                  id="collab-advance-owner"
                  data-testid="collab-advance-owner-input"
                  value={advanceDraft.owner}
                  placeholder="例如：质检员-陈刚"
                  onChange={(event) => {
                    const value = event.target.value
                    setAdvanceDraft((prev) => (prev === undefined ? prev : { ...prev, owner: value }))
                    setAdvanceError(undefined)
                  }}
                />
              </Field>

              <label className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/30 px-3.5 py-3">
                <Checkbox
                  checked={advanceDraft.complete}
                  data-testid="collab-advance-complete"
                  aria-label="是否完成"
                  onCheckedChange={(checked) => {
                    setAdvanceDraft((prev) => (prev === undefined ? prev : { ...prev, complete: checked }))
                    setAdvanceError(undefined)
                  }}
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-foreground">是否完成</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                    勾选后本次推进将单据标记为「已闭环」，下一环节记为「已闭环」；不勾选则保持「进行中」。
                  </span>
                </span>
              </label>

              {advanceError === undefined ? null : (
                <Alert tone="error" data-testid="collab-advance-error">
                  {advanceError}
                </Alert>
              )}

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeAdvance}
                  disabled={advanceMutation.isPending}
                >
                  取消
                </Button>
                <Button type="submit" data-testid="collab-advance-submit" disabled={advanceMutation.isPending}>
                  {advanceMutation.isPending ? (
                    <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                  ) : null}
                  {advanceMutation.isPending
                    ? "推进中…"
                    : advanceDraft.complete
                      ? "推进并闭环"
                      : "推进流转"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
