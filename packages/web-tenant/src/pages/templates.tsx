import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Copy,
  Download,
  FileText,
  History,
  Loader2,
  Pencil,
  Plus,
  Power,
  Printer,
  Trash2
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Switch,
  cn,
  expectData,
  useToast,
  type DocTemplate,
  type DocTemplateVersion
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { exportMerchantCsv } from "@/lib/download"
import { localizeTenantError } from "@/lib/error-text"
import type { BadgeTone } from "@/lib/labels"
import { formatLocalDateTime } from "@/lib/merchant-format"

interface FieldDraft {
  readonly label: string
  readonly type: string
}

interface TemplateFormValues {
  readonly name: string
  readonly category: string
  readonly appliesTo: string
  readonly fields: ReadonlyArray<FieldDraft>
  readonly editLock: boolean
  readonly versionLog: boolean
  readonly autoArchive: boolean
  readonly allowExport: boolean
}

const TEMPLATES_QUERY_KEY = ["merchant", "templates"] as const

const FIELD_TYPE_OPTIONS = [
  "文本",
  "数字",
  "日期",
  "选择",
  "金额",
  "下拉选择",
  "人员选择",
  "附件",
  "关联单据"
] as const

const FIELD_TYPE_ALIASES: Readonly<Record<string, string>> = {
  text: "文本",
  string: "文本",
  number: "数字",
  int: "数字",
  date: "日期",
  select: "选择",
  dropdown: "下拉选择",
  amount: "金额",
  money: "金额",
  person: "人员选择",
  user: "人员选择",
  attachment: "附件",
  file: "附件",
  relation: "关联单据"
}

const normalizeFieldType = (value: string): string => {
  const trimmed = value.trim()
  if (trimmed === "") return "文本"
  return FIELD_TYPE_ALIASES[trimmed.toLowerCase()] ?? trimmed
}

const fieldTypeChoices = (current: string): ReadonlyArray<string> => {
  const normalized = normalizeFieldType(current)
  return FIELD_TYPE_OPTIONS.includes(normalized as (typeof FIELD_TYPE_OPTIONS)[number])
    ? FIELD_TYPE_OPTIONS
    : [...FIELD_TYPE_OPTIONS, normalized]
}

const finiteMs = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null

const formatUpdatedAt = (value: unknown): string => {
  const ms = finiteMs(value)
  return ms === null ? "-" : formatLocalDateTime(ms)
}

const erroredText = (error: unknown): string => localizeTenantError(error)

const emptyDraft = (): FieldDraft => ({ label: "", type: "文本" })

const draftFromTemplate = (template: DocTemplate): ReadonlyArray<FieldDraft> =>
  template.fields.length === 0
    ? [emptyDraft()]
    : template.fields.map((field) => ({
        label: field.label,
        type: normalizeFieldType(field.type)
      }))

const TemplateSwitchBadge = ({
  label,
  enabled
}: {
  readonly label: string
  readonly enabled: boolean
}) => (
  <Badge variant={enabled ? "info" : "secondary"}>
    {label}
    {enabled ? "" : " 关"}
  </Badge>
)

const statusTone = (enabled: boolean): BadgeTone => (enabled ? "success" : "secondary")

const TemplateFormDialog = ({
  open,
  editing,
  name,
  category,
  appliesTo,
  fields,
  editLock,
  versionLog,
  autoArchive,
  allowExport,
  error,
  pending,
  onNameChange,
  onCategoryChange,
  onAppliesToChange,
  onFieldChange,
  onFieldTypeChange,
  onFieldAdd,
  onFieldRemove,
  onEditLockChange,
  onVersionLogChange,
  onAutoArchiveChange,
  onAllowExportChange,
  onSubmit,
  onClose
}: {
  readonly open: boolean
  readonly editing: DocTemplate | undefined
  readonly name: string
  readonly category: string
  readonly appliesTo: string
  readonly fields: ReadonlyArray<FieldDraft>
  readonly editLock: boolean
  readonly versionLog: boolean
  readonly autoArchive: boolean
  readonly allowExport: boolean
  readonly error: string | undefined
  readonly pending: boolean
  readonly onNameChange: (value: string) => void
  readonly onCategoryChange: (value: string) => void
  readonly onAppliesToChange: (value: string) => void
  readonly onFieldChange: (index: number, value: string) => void
  readonly onFieldTypeChange: (index: number, value: string) => void
  readonly onFieldAdd: () => void
  readonly onFieldRemove: (index: number) => void
  readonly onEditLockChange: (value: boolean) => void
  readonly onVersionLogChange: (value: boolean) => void
  readonly onAutoArchiveChange: (value: boolean) => void
  readonly onAllowExportChange: (value: boolean) => void
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void
  readonly onClose: () => void
}) => (
  <Dialog
    open={open}
    onOpenChange={(nextOpen) => {
      if (!nextOpen) onClose()
    }}
  >
    <DialogContent
      className="max-h-[88vh] max-w-2xl overflow-y-auto"
      data-testid="template-dialog"
    >
      <DialogHeader>
        <DialogTitle>{editing === undefined ? "新建单据模板" : `编辑模板 · ${editing.name}`}</DialogTitle>
        <DialogDescription>
          模板保存后，历史单据仍保留创建时的字段结构
        </DialogDescription>
      </DialogHeader>

      <form className="flex flex-col gap-4" onSubmit={onSubmit} data-testid="template-form">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="模板名称" htmlFor="template-name">
            <Input
              id="template-name"
              data-testid="template-name-input"
              placeholder="例如：费用报销单"
              value={name}
              disabled={pending}
              onChange={(event) => onNameChange(event.target.value)}
            />
          </Field>
          <Field label="分类" htmlFor="template-category">
            <Input
              id="template-category"
              data-testid="template-category-input"
              placeholder="例如：财务账 / 人事账 / 通用"
              value={category}
              disabled={pending}
              onChange={(event) => onCategoryChange(event.target.value)}
            />
          </Field>
        </div>

        <Field label="适用" htmlFor="template-applies">
          <Input
            id="template-applies"
            data-testid="template-applies-input"
            placeholder="例如：制单文员 / 审核会计 / 出纳"
            value={appliesTo}
            disabled={pending}
            onChange={(event) => onAppliesToChange(event.target.value)}
          />
        </Field>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-medium leading-none">表单字段</p>
              <p className="mt-1 text-xs text-muted-foreground">
                字段可增删排序；模板保存后，历史单据仍保留创建时的字段结构
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="template-field-add"
              disabled={pending}
              onClick={onFieldAdd}
            >
              <Plus className="size-3.5" strokeWidth={1.7} />
              添加字段
            </Button>
          </div>

          {fields.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
              暂无字段，点击「添加字段」为模板补充表单字段
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {fields.map((field, index) => (
                <div
                  key={index}
                  className="flex items-center gap-2"
                  data-testid={`template-field-row-${index}`}
                >
                  <Input
                    aria-label={`字段 ${index + 1} 名称`}
                    data-testid={`template-field-label-${index}`}
                    placeholder="字段名称，如：申请人"
                    value={field.label}
                    disabled={pending}
                    onChange={(event) => onFieldChange(index, event.target.value)}
                  />
                  <Select
                    className="w-32 shrink-0"
                    aria-label={`字段 ${index + 1} 类型`}
                    data-testid={`template-field-type-${index}`}
                    value={field.type}
                    disabled={pending}
                    onChange={(event) => onFieldTypeChange(index, event.target.value)}
                  >
                    {fieldTypeChoices(field.type).map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </Select>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`删除字段 ${index + 1}`}
                    data-testid={`template-field-remove-${index}`}
                    className="shrink-0 text-muted-foreground hover:text-destructive"
                    disabled={pending}
                    onClick={() => onFieldRemove(index)}
                  >
                    <Trash2 className="size-4" strokeWidth={1.7} />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium leading-none">协同规则</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm text-foreground">
              <span>开启编辑锁</span>
              <Switch
                data-testid="template-lock-switch"
                checked={editLock}
                disabled={pending}
                onCheckedChange={onEditLockChange}
              />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm text-foreground">
              <span>留存版本记录</span>
              <Switch
                data-testid="template-log-switch"
                checked={versionLog}
                disabled={pending}
                onCheckedChange={onVersionLogChange}
              />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm text-foreground">
              <span>审批后自动归档</span>
              <Switch
                data-testid="template-archive-switch"
                checked={autoArchive}
                disabled={pending}
                onCheckedChange={onAutoArchiveChange}
              />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm text-foreground">
              <span>允许导出 Excel/PDF</span>
              <Switch
                data-testid="template-export-switch"
                checked={allowExport}
                disabled={pending}
                onCheckedChange={onAllowExportChange}
              />
            </label>
          </div>
        </div>

        {error === undefined ? null : (
          <Alert tone="error" data-testid="template-form-error">
            {error}
          </Alert>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            取消
          </Button>
          <Button type="submit" data-testid="template-submit" disabled={pending}>
            {pending ? (
              <>
                <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                保存中…
              </>
            ) : (
              "保存模板"
            )}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
)

export const TemplatesPage = () => {
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<DocTemplate | undefined>(undefined)
  const [formName, setFormName] = useState("")
  const [formCategory, setFormCategory] = useState("")
  const [formAppliesTo, setFormAppliesTo] = useState("")
  const [formFields, setFormFields] = useState<ReadonlyArray<FieldDraft>>([emptyDraft()])
  const [formEditLock, setFormEditLock] = useState(true)
  const [formVersionLog, setFormVersionLog] = useState(true)
  const [formAutoArchive, setFormAutoArchive] = useState(true)
  const [formAllowExport, setFormAllowExport] = useState(true)
  const [formError, setFormError] = useState<string | undefined>(undefined)

  const [versionsTemplate, setVersionsTemplate] = useState<DocTemplate | undefined>(undefined)
  const [exporting, setExporting] = useState(false)
  const [busyId, setBusyId] = useState<string | undefined>(undefined)

  const templatesQuery = useQuery({
    queryKey: TEMPLATES_QUERY_KEY,
    queryFn: async () =>
      expectData(await api.GET("/merchant/ops/templates")).templates
  })

  const versionsQuery = useQuery({
    queryKey: ["merchant", "templates", versionsTemplate?.id ?? "", "versions"],
    enabled: versionsTemplate !== undefined,
    queryFn: async () => {
      const id = versionsTemplate?.id
      if (id === undefined) return []
      return expectData(
        await api.GET("/merchant/ops/templates/{id}/versions", {
          params: { path: { id } }
        })
      ).versions
    }
  })

  const refreshTemplates = () =>
    queryClient.invalidateQueries({ queryKey: TEMPLATES_QUERY_KEY })

  const saveMutation = useMutation({
    mutationFn: async (input: { readonly id: string | undefined; readonly values: TemplateFormValues }) => {
      if (input.id === undefined) {
        return expectData(
          await api.POST("/merchant/ops/templates", {
            body: {
              name: input.values.name,
              category: input.values.category,
              appliesTo: input.values.appliesTo,
              fields: input.values.fields.map((field) => ({ label: field.label, type: field.type })),
              editLock: input.values.editLock,
              versionLog: input.values.versionLog,
              autoArchive: input.values.autoArchive,
              allowExport: input.values.allowExport
            }
          })
        )
      }
      return expectData(
        await api.PUT("/merchant/ops/templates/{id}", {
          params: { path: { id: input.id } },
          body: {
            name: input.values.name,
            category: input.values.category,
            appliesTo: input.values.appliesTo,
            fields: input.values.fields.map((field) => ({ label: field.label, type: field.type })),
            editLock: input.values.editLock,
            versionLog: input.values.versionLog,
            autoArchive: input.values.autoArchive,
            allowExport: input.values.allowExport
          }
        })
      )
    },
    onSuccess: () => {
      void refreshTemplates()
    }
  })

  const toggleMutation = useMutation({
    mutationFn: async (id: string) =>
      expectData(
        await api.POST("/merchant/ops/templates/{id}/toggle", {
          params: { path: { id } }
        })
      ),
    onSuccess: () => {
      void refreshTemplates()
    }
  })

  const duplicateMutation = useMutation({
    mutationFn: async (id: string) =>
      expectData(
        await api.POST("/merchant/ops/templates/{id}/duplicate", {
          params: { path: { id } }
        })
      ),
    onSuccess: () => {
      void refreshTemplates()
    }
  })

  const templates = templatesQuery.data ?? []
  const enabledCount = templates.filter((template) => template.enabled).length

  const resetFormError = () => setFormError(undefined)

  const openCreate = () => {
    setEditing(undefined)
    setFormName("")
    setFormCategory("")
    setFormAppliesTo("")
    setFormFields([emptyDraft()])
    setFormEditLock(true)
    setFormVersionLog(true)
    setFormAutoArchive(true)
    setFormAllowExport(true)
    setFormError(undefined)
    saveMutation.reset()
    setFormOpen(true)
  }

  const openEdit = (template: DocTemplate) => {
    setEditing(template)
    setFormName(template.name)
    setFormCategory(template.category)
    setFormAppliesTo(template.appliesTo)
    setFormFields(draftFromTemplate(template))
    setFormEditLock(template.editLock)
    setFormVersionLog(template.versionLog)
    setFormAutoArchive(template.autoArchive)
    setFormAllowExport(template.allowExport)
    setFormError(undefined)
    saveMutation.reset()
    setFormOpen(true)
  }

  const closeForm = () => {
    if (saveMutation.isPending) return
    setFormOpen(false)
    setFormError(undefined)
    saveMutation.reset()
  }

  const updateFieldLabel = (index: number, value: string) => {
    setFormFields((previous) =>
      previous.map((field, fieldIndex) => (fieldIndex === index ? { ...field, label: value } : field))
    )
    resetFormError()
  }

  const updateFieldType = (index: number, value: string) => {
    setFormFields((previous) =>
      previous.map((field, fieldIndex) => (fieldIndex === index ? { ...field, type: value } : field))
    )
    resetFormError()
  }

  const addField = () => {
    setFormFields((previous) => [...previous, emptyDraft()])
    resetFormError()
  }

  const removeField = (index: number) => {
    setFormFields((previous) => previous.filter((_, fieldIndex) => fieldIndex !== index))
    resetFormError()
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saveMutation.isPending) return
    const name = formName.trim()
    const category = formCategory.trim()
    const appliesTo = formAppliesTo.trim()
    if (name === "") {
      setFormError("请填写模板名称。")
      return
    }
    if (category === "") {
      setFormError("请填写分类。")
      return
    }
    if (appliesTo === "") {
      setFormError("请填写适用对象。")
      return
    }
    const fields = formFields
      .map((field) => ({ label: field.label.trim(), type: field.type }))
      .filter((field) => field.label !== "")
    if (fields.length === 0) {
      setFormError("请至少添加 1 个字段。")
      return
    }
    setFormError(undefined)
    const targetId = editing?.id
    try {
      const saved = await saveMutation.mutateAsync({
        id: targetId,
        values: {
          name,
          category,
          appliesTo,
          fields,
          editLock: formEditLock,
          versionLog: formVersionLog,
          autoArchive: formAutoArchive,
          allowExport: formAllowExport
        }
      })
      setFormOpen(false)
      setEditing(undefined)
      setFormError(undefined)
      toast({
        title: targetId === undefined ? "模板已保存，可在台账中选用" : "模板已更新",
        description:
          targetId === undefined
            ? `「${saved.name}」已创建（v${saved.version}）。`
            : `「${saved.name}」已更新为 v${saved.version}。`,
        tone: "success"
      })
    } catch (error) {
      setFormError(erroredText(error))
    }
  }

  const handleToggle = async (template: DocTemplate) => {
    if (busyId !== undefined) return
    setBusyId(template.id)
    try {
      const updated = await toggleMutation.mutateAsync(template.id)
      toast({
        title: updated.enabled ? "已启用模板" : "已停用模板",
        description: updated.enabled
          ? `已启用模板「${template.name}」，可在台账中选用。`
          : `已停用模板「${template.name}」，历史单据不受影响。`,
        tone: "success"
      })
    } catch (error) {
      toast({ title: "模板状态更新失败", description: erroredText(error), tone: "error" })
    } finally {
      setBusyId(undefined)
    }
  }

  const handleDuplicate = async (template: DocTemplate) => {
    if (busyId !== undefined) return
    setBusyId(template.id)
    try {
      const duplicated = await duplicateMutation.mutateAsync(template.id)
      toast({
        title: "已复制模板",
        description: `已生成「${duplicated.name}」。`,
        tone: "success"
      })
    } catch (error) {
      toast({ title: "复制模板失败", description: erroredText(error), tone: "error" })
    } finally {
      setBusyId(undefined)
    }
  }

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const exported = await exportMerchantCsv("templates")
      toast({
        title: "已导出模板配置",
        description: exported.filename,
        tone: "success"
      })
    } catch (error) {
      toast({ title: "导出失败", description: erroredText(error), tone: "error" })
    } finally {
      setExporting(false)
    }
  }

  const headerDescription = `老板 / 管理员可配置各部门单据字段、权限与协同规则；修改模板不影响已生成的历史单据 · 共 ${templates.length} 个模板（启用 ${enabledCount} 个）`

  const headerActions = (
    <>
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
        导出模板配置
      </Button>
      <Button type="button" variant="outline" data-testid="print-page" onClick={() => window.print()}>
        <Printer className="size-4" strokeWidth={1.7} />
        打印
      </Button>
      <Button
        type="button"
        data-testid="template-create"
        disabled={templatesQuery.data === undefined && templatesQuery.isPending}
        onClick={openCreate}
      >
        <Plus className="size-4" strokeWidth={1.7} />
        新建模板
      </Button>
    </>
  )

  const versions = versionsQuery.data ?? []

  return (
    <div data-testid="page-templates">
      <PageHeader title="单据模板" description={headerDescription} actions={headerActions} />

      {templatesQuery.isPending ? (
        <LoadingState label="正在加载单据模板…" />
      ) : templatesQuery.isError ? (
        <ErrorState
          message={erroredText(templatesQuery.error)}
          onRetry={() => void templatesQuery.refetch()}
        />
      ) : templates.length === 0 ? (
        <EmptyState
          title="暂无单据模板"
          description="点击「新建模板」配置第一个部门单据模板。"
          action={
            <Button type="button" size="sm" data-testid="template-create-empty" onClick={openCreate}>
              <Plus className="size-3.5" strokeWidth={1.7} />
              新建模板
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {templates.map((template) => {
            const busy = busyId === template.id
            return (
              <Card key={template.id} data-testid="template-row" data-template-id={template.id}>
                <CardHeader className="flex-row items-start justify-between gap-2 px-5 pt-5 pb-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
                      >
                        <FileText className="size-4" strokeWidth={1.7} />
                      </span>
                      <CardTitle className="truncate text-[15px]">{template.name}</CardTitle>
                    </div>
                    <CardDescription className="mt-2 leading-relaxed">
                      {template.category} · {template.fields.length} 个字段 · 适用：{template.appliesTo}
                    </CardDescription>
                  </div>
                  <Badge variant={statusTone(template.enabled)}>
                    {template.enabled ? "启用" : "停用"}
                  </Badge>
                </CardHeader>

                <CardContent className="flex flex-col gap-3 px-5 pt-2 pb-5">
                  <div className="flex flex-wrap gap-1.5">
                    <TemplateSwitchBadge label="编辑锁" enabled={template.editLock} />
                    <TemplateSwitchBadge label="版本记录" enabled={template.versionLog} />
                    <TemplateSwitchBadge label="自动归档" enabled={template.autoArchive} />
                    <TemplateSwitchBadge label="允许导出" enabled={template.allowExport} />
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {template.fields.length === 0 ? (
                      <span className="text-xs text-muted-foreground">暂未配置字段</span>
                    ) : (
                      template.fields.map((field, index) => (
                        <span
                          key={`${field.label}-${index}`}
                          data-testid="template-field-badge"
                          className="inline-flex items-center overflow-hidden rounded-md border border-border text-[11px]"
                        >
                          <span className="bg-muted/50 px-1.5 py-0.5 text-foreground">{field.label}</span>
                          <span className="px-1.5 py-0.5 text-muted-foreground">
                            {normalizeFieldType(field.type)}
                          </span>
                        </span>
                      ))
                    )}
                  </div>

                  <p className="text-[11px] text-muted-foreground">
                    v{template.version} · 更新于 {formatUpdatedAt(template.updatedAtMs)}
                  </p>

                  <div className="flex flex-wrap items-center gap-1 border-t border-border pt-2.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="px-1.5 text-primary hover:text-primary"
                      data-testid="template-edit"
                      disabled={busy}
                      onClick={() => openEdit(template)}
                    >
                      <Pencil className="size-3.5" strokeWidth={1.7} />
                      编辑
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="px-1.5 text-muted-foreground hover:text-foreground"
                      data-testid="template-duplicate"
                      disabled={busy}
                      onClick={() => void handleDuplicate(template)}
                    >
                      {busy && duplicateMutation.isPending ? (
                        <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
                      ) : (
                        <Copy className="size-3.5" strokeWidth={1.7} />
                      )}
                      复制
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="px-1.5 text-muted-foreground hover:text-foreground"
                      data-testid="template-versions"
                      onClick={() => setVersionsTemplate(template)}
                    >
                      <History className="size-3.5" strokeWidth={1.7} />
                      版本
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className={cn(
                        "ml-auto px-1.5",
                        template.enabled
                          ? "text-muted-foreground hover:text-foreground"
                          : "text-primary hover:text-primary"
                      )}
                      data-testid="template-toggle"
                      disabled={busy}
                      onClick={() => void handleToggle(template)}
                    >
                      {busy && toggleMutation.isPending ? (
                        <Loader2 className="size-3.5 animate-spin" strokeWidth={1.7} />
                      ) : (
                        <Power className="size-3.5" strokeWidth={1.7} />
                      )}
                      {template.enabled ? "停用" : "启用"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>模板能力说明</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 pt-3 sm:grid-cols-3">
          <div>
            <p className="mb-1 text-sm font-medium text-foreground">可配置字段类型</p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              文本、金额、日期、下拉选择、人员选择、附件、关联单据（合同/订单/工单/入库单）
            </p>
          </div>
          <div>
            <p className="mb-1 text-sm font-medium text-foreground">权限分级</p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              新增 / 编辑 / 审核 / 导出 分别按角色授权；制单不能审核，审核不改原始制单内容
            </p>
          </div>
          <div>
            <p className="mb-1 text-sm font-medium text-foreground">两种账册形态</p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              结构化单据：字段固定，可汇总进看板；自由台账：在线表格备查，不自动进入统计
            </p>
          </div>
        </CardContent>
      </Card>

      <TemplateFormDialog
        open={formOpen}
        editing={editing}
        name={formName}
        category={formCategory}
        appliesTo={formAppliesTo}
        fields={formFields}
        editLock={formEditLock}
        versionLog={formVersionLog}
        autoArchive={formAutoArchive}
        allowExport={formAllowExport}
        error={formError}
        pending={saveMutation.isPending}
        onNameChange={(value) => {
          setFormName(value)
          resetFormError()
        }}
        onCategoryChange={(value) => {
          setFormCategory(value)
          resetFormError()
        }}
        onAppliesToChange={(value) => {
          setFormAppliesTo(value)
          resetFormError()
        }}
        onFieldChange={updateFieldLabel}
        onFieldTypeChange={updateFieldType}
        onFieldAdd={addField}
        onFieldRemove={removeField}
        onEditLockChange={setFormEditLock}
        onVersionLogChange={setFormVersionLog}
        onAutoArchiveChange={setFormAutoArchive}
        onAllowExportChange={setFormAllowExport}
        onSubmit={(event) => void handleSubmit(event)}
        onClose={closeForm}
      />

      <Dialog
        open={versionsTemplate !== undefined}
        onOpenChange={(open) => {
          if (!open) setVersionsTemplate(undefined)
        }}
      >
        <DialogContent
          className="max-h-[88vh] max-w-2xl overflow-y-auto"
          data-testid="template-versions-dialog"
        >
          <DialogHeader>
            <DialogTitle>
              {versionsTemplate === undefined ? "版本记录" : `版本记录 · ${versionsTemplate.name}`}
            </DialogTitle>
            <DialogDescription>
              新建、编辑与复制模板时生成版本快照，历史版本保留可查
            </DialogDescription>
          </DialogHeader>

          {versionsQuery.isPending ? (
            <LoadingState label="正在加载版本记录…" />
          ) : versionsQuery.isError ? (
            <ErrorState
              message={erroredText(versionsQuery.error)}
              onRetry={() => void versionsQuery.refetch()}
            />
          ) : versions.length === 0 ? (
            <EmptyState title="暂无版本记录" description="该模板尚未产生版本快照。" />
          ) : (
            <div className="overflow-hidden rounded-lg border border-border">
              <Table>
                <TableHeader className="bg-muted/40">
                  <TableRow>
                    <TableHead>版本</TableHead>
                    <TableHead>说明</TableHead>
                    <TableHead>修改人</TableHead>
                    <TableHead>时间</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {versions.map((version: DocTemplateVersion) => (
                    <TableRow key={version.id} data-testid="template-version-row">
                      <TableCell className="font-medium whitespace-nowrap text-foreground">
                        v{version.version}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{version.note}</TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">
                        {version.changedBy}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
                        {formatUpdatedAt(version.createdAtMs)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setVersionsTemplate(undefined)}>
              关闭
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
