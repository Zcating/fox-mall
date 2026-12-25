import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { AtSign, Loader2, Paperclip, Search, Send } from "lucide-react"
import {
  Alert,
  Button,
  Card,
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
  cn,
  expectData,
  useToast,
  type ChatConversation,
  type ChatConversationsResponse
} from "@fox-mall/web-core"
import { api } from "@/app-services"
import { localizeTenantError } from "@/lib/error-text"

const CONVERSATIONS_QUERY_KEY = ["merchant", "chat", "conversations"] as const
const messagesQueryKey = (id: string) => ["merchant", "chat", "messages", id] as const

type ChatCategory = "group" | "collab" | "dm" | "announcement"
type ChatFilter = "all" | ChatCategory

const CHAT_FILTERS: ReadonlyArray<{ readonly value: ChatFilter; readonly label: string }> = [
  { value: "all", label: "全部" },
  { value: "group", label: "部门群" },
  { value: "collab", label: "协作会话" },
  { value: "dm", label: "私聊" },
  { value: "announcement", label: "公告通知" }
]

const KIND_OPTIONS: ReadonlyArray<string> = ["群聊", "协作", "私聊", "公告"]

const CATEGORY_META: Readonly<
  Record<ChatCategory, { readonly glyph: string; readonly tileClass: string; readonly suffix: string }>
> = {
  group: { glyph: "群", tileClass: "bg-amber-500/15 text-amber-700", suffix: " · 部门群" },
  collab: { glyph: "协", tileClass: "bg-blue-500/12 text-blue-700", suffix: " · 跨部门协作" },
  dm: { glyph: "私", tileClass: "bg-emerald-500/12 text-emerald-700", suffix: "" },
  announcement: { glyph: "告", tileClass: "bg-violet-500/12 text-violet-700", suffix: " · 公告通知" }
}

const categoryOf = (conversation: ChatConversation): ChatCategory => {
  const kind = conversation.kind.trim()
  if (kind === "dm" || kind === "私聊") return "dm"
  if (kind === "collab" || kind === "协作") return "collab"
  if (kind === "announcement" || kind === "公告") return "announcement"
  if (conversation.meta.trim().length > 0) return "collab"
  if (conversation.title.includes("公告") || conversation.title.includes("通知")) return "announcement"
  return "group"
}

export const ChatPage = () => {
  const queryClient = useQueryClient()
  const { toast } = useToast()

  const [filter, setFilter] = useState<ChatFilter>("all")
  const [keyword, setKeyword] = useState("")
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined)
  const [draft, setDraft] = useState("")
  const [sendError, setSendError] = useState<string | undefined>(undefined)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [newKind, setNewKind] = useState("群聊")
  const [newTitle, setNewTitle] = useState("")
  const [dialogError, setDialogError] = useState<string | undefined>(undefined)

  const conversationsQuery = useQuery({
    queryKey: CONVERSATIONS_QUERY_KEY,
    queryFn: async () => expectData(await api.GET("/merchant/ops/chat/conversations"))
  })

  const conversations = conversationsQuery.data?.conversations ?? []
  const normalizedKeyword = keyword.trim().toLowerCase()
  const filteredConversations = conversations.filter((conversation) => {
    if (filter !== "all" && categoryOf(conversation) !== filter) return false
    if (normalizedKeyword.length === 0) return true
    return [conversation.title, conversation.preview, conversation.meta].some((field) =>
      field.toLowerCase().includes(normalizedKeyword)
    )
  })

  const currentConversation =
    conversations.find((conversation) => conversation.id === selectedId) ??
    filteredConversations[0] ??
    conversations[0]
  const currentId = currentConversation?.id

  const messagesQuery = useQuery({
    queryKey: ["merchant", "chat", "messages", currentId ?? "none"] as const,
    queryFn: async () => {
      if (currentId === undefined) throw new Error("conversation is not selected")
      return expectData(
        await api.GET("/merchant/ops/chat/conversations/{id}/messages", {
          params: { path: { id: currentId } }
        })
      )
    },
    enabled: currentId !== undefined
  })

  const sendMutation = useMutation({
    mutationFn: async (input: { readonly conversationId: string; readonly content: string }) =>
      expectData(
        await api.POST("/merchant/ops/chat/conversations/{id}/messages", {
          params: { path: { id: input.conversationId } },
          body: { content: input.content }
        })
      )
  })

  const createConversationMutation = useMutation({
    mutationFn: async (input: { readonly kind: string; readonly title: string }) =>
      expectData(
        await api.POST("/merchant/ops/chat/conversations", {
          body: { kind: input.kind, title: input.title }
        })
      )
  })

  const messages = messagesQuery.data?.messages ?? []
  const activeCategory = currentConversation === undefined ? undefined : categoryOf(currentConversation)

  const clearFilters = () => {
    setFilter("all")
    setKeyword("")
  }

  const openDialog = () => {
    setNewKind("群聊")
    setNewTitle("")
    setDialogError(undefined)
    setDialogOpen(true)
  }

  const closeDialog = () => {
    if (createConversationMutation.isPending) return
    setDialogOpen(false)
    setDialogError(undefined)
  }

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (createConversationMutation.isPending) return
    const title = newTitle.trim()
    if (newKind.trim().length === 0) {
      setDialogError("请选择会话类型。")
      return
    }
    if (title.length === 0) {
      setDialogError("请填写会话标题。")
      return
    }
    try {
      const created = await createConversationMutation.mutateAsync({ kind: newKind, title })
      queryClient.setQueryData<ChatConversationsResponse>(CONVERSATIONS_QUERY_KEY, (prev) =>
        prev === undefined ? prev : { conversations: [...prev.conversations, created] }
      )
      queryClient.setQueryData(messagesQueryKey(created.id), { conversation: created, messages: [] })
      void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: messagesQueryKey(created.id) })
      setSelectedId(created.id)
      setFilter("all")
      setKeyword("")
      setDialogOpen(false)
      setDialogError(undefined)
      toast({
        title: "会话已创建",
        description: `「${created.title}」已创建并选中，可直接发送第一条消息。`,
        tone: "success"
      })
    } catch (error) {
      setDialogError(localizeTenantError(error))
    }
  }

  const handleSend = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (currentId === undefined || sendMutation.isPending) return
    const content = draft.trim()
    if (content.length === 0) {
      setSendError("请输入消息内容。")
      return
    }
    setSendError(undefined)
    try {
      const data = await sendMutation.mutateAsync({ conversationId: currentId, content })
      setSelectedId(currentId)
      queryClient.setQueryData(messagesQueryKey(currentId), data)
      void queryClient.invalidateQueries({ queryKey: messagesQueryKey(currentId) })
      void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_QUERY_KEY })
      setDraft("")
      setSendError(undefined)
    } catch (error) {
      const text = localizeTenantError(error)
      setSendError(text)
      toast({ title: "消息发送失败", description: text, tone: "error" })
    }
  }

  return (
    <div data-testid="page-chat" className="flex flex-col gap-5">
      <PageHeader
        title="协同沟通"
        description="部门群、跨部门单据协作、私聊与公告通知统一入口 · 消息与关联单据双向留痕，@ 指派直达责任人"
        actions={
          <Button type="button" data-testid="chat-new-conversation" onClick={openDialog}>
            ＋ 新建会话
          </Button>
        }
      />

      {conversationsQuery.isPending ? (
        <LoadingState label="正在加载会话…" />
      ) : conversationsQuery.isError ? (
        <ErrorState
          message={localizeTenantError(conversationsQuery.error)}
          onRetry={() => void conversationsQuery.refetch()}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="grid min-h-[620px] lg:grid-cols-[320px_minmax(0,1fr)]">
            <div className="flex min-h-0 flex-col border-b border-border lg:border-r lg:border-b-0">
              <div className="flex flex-col gap-2.5 border-b border-border px-3.5 py-3">
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                    strokeWidth={1.7}
                  />
                  <Input
                    value={keyword}
                    onChange={(event) => setKeyword(event.target.value)}
                    placeholder="搜索会话 / 成员 / 单据号"
                    aria-label="搜索会话"
                    data-testid="chat-search"
                    className="pl-8"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CHAT_FILTERS.map((option) => {
                    const active = filter === option.value
                    return (
                      <button
                        key={option.value}
                        type="button"
                        data-testid={`chat-filter-${option.value}`}
                        aria-pressed={active}
                        onClick={() => setFilter(option.value)}
                        className={cn(
                          "inline-flex h-6 items-center rounded-full border px-2.5 text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                          active
                            ? "border-primary/30 bg-primary/10 font-medium text-primary"
                            : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                        )}
                      >
                        {option.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-1.5 lg:max-h-[calc(100vh-20rem)]">
                {conversations.length === 0 ? (
                  <EmptyState
                    title="暂无会话"
                    description="点击「＋ 新建会话」发起部门群、协作会话、私聊或公告通知。"
                    className="m-3"
                    action={
                      <Button type="button" size="sm" data-testid="chat-empty-new" onClick={openDialog}>
                        ＋ 新建会话
                      </Button>
                    }
                  />
                ) : filteredConversations.length === 0 ? (
                  <EmptyState
                    title="没有匹配的会话"
                    description="可切换会话类型或清空搜索关键词查看全部会话。"
                    className="m-3"
                    action={
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="chat-filter-clear"
                        onClick={clearFilters}
                      >
                        清除筛选
                      </Button>
                    }
                  />
                ) : (
                  <div className="flex flex-col gap-0.5" data-testid="chat-conversation-list">
                    {filteredConversations.map((conversation) => {
                      const category = categoryOf(conversation)
                      const meta = CATEGORY_META[category]
                      const active = currentConversation?.id === conversation.id
                      return (
                        <button
                          key={conversation.id}
                          type="button"
                          data-testid="chat-conversation-row"
                          data-conversation-id={conversation.id}
                          data-chat-category={category}
                          data-active={active ? "true" : "false"}
                          aria-current={active ? "true" : undefined}
                          onClick={() => setSelectedId(conversation.id)}
                          className={cn(
                            "flex w-full items-start gap-2.5 rounded-lg border-l-2 px-2.5 py-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                            active ? "border-primary bg-primary/8" : "border-transparent hover:bg-muted/60"
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              "flex size-9 shrink-0 items-center justify-center rounded-lg text-sm font-semibold",
                              meta.tileClass
                            )}
                          >
                            {meta.glyph}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline justify-between gap-2">
                              <span
                                className={cn(
                                  "truncate text-sm text-foreground",
                                  active ? "font-semibold" : "font-medium"
                                )}
                              >
                                {conversation.title}
                              </span>
                              <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                                {conversation.timeLabel}
                              </span>
                            </span>
                            <span className="mt-0.5 flex items-center justify-between gap-2">
                              <span className="truncate text-xs text-muted-foreground">
                                {conversation.preview.length > 0 ? conversation.preview : "暂无消息"}
                              </span>
                              {conversation.unread > 0 ? (
                                <span
                                  data-testid="chat-unread-badge"
                                  className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-destructive px-1 text-[10.5px] leading-none font-semibold text-white tabular-nums"
                                >
                                  {conversation.unread}
                                </span>
                              ) : null}
                            </span>
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="flex min-h-0 flex-col">
              {currentConversation === undefined ? (
                <EmptyState
                  title="暂无会话"
                  description="新建或选择一个会话后，即可查看消息并发送。"
                  className="m-6"
                />
              ) : (
                <>
                  <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-3.5">
                    <div className="min-w-0">
                      <h2
                        className="truncate text-sm font-semibold text-foreground"
                        data-testid="chat-current-title"
                      >
                        {currentConversation.title}
                      </h2>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {currentConversation.meta.trim().length > 0
                          ? `关联单据：${currentConversation.meta} · `
                          : ""}
                        {currentConversation.memberCount} 人
                        {activeCategory === undefined ? "" : CATEGORY_META[activeCategory].suffix}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="shrink-0 px-1.5 text-primary hover:text-primary"
                      data-testid="chat-members"
                      onClick={() =>
                        toast({
                          title: "查看会话成员与角色",
                          description: `${currentConversation.title} · ${currentConversation.memberCount} 人`
                        })
                      }
                    >
                      成员
                    </Button>
                  </div>

                  <div
                    className="min-h-[320px] flex-1 overflow-y-auto bg-muted/20 px-4 py-4 lg:max-h-[calc(100vh-32rem)]"
                    data-testid="chat-message-list"
                  >
                    {messagesQuery.isPending ? (
                      <LoadingState label="正在加载消息…" />
                    ) : messagesQuery.isError ? (
                      <ErrorState
                        message={localizeTenantError(messagesQuery.error)}
                        onRetry={() => void messagesQuery.refetch()}
                      />
                    ) : messages.length === 0 ? (
                      <div className="flex min-h-[280px] items-center justify-center">
                        <EmptyState
                          title="暂无消息"
                          description="发送第一条消息，开始与同事协同。"
                          className="w-full max-w-md"
                        />
                      </div>
                    ) : (
                      <div className="flex flex-col gap-3.5">
                        {messages.map((message) => (
                          <div
                            key={message.id}
                            data-testid="chat-message-row"
                            data-message-id={message.id}
                            data-mine={message.mine ? "true" : "false"}
                            className={cn(
                              "flex flex-col gap-1",
                              message.mine ? "items-end" : "items-start"
                            )}
                          >
                            {message.mine ? null : (
                              <span className="px-1 text-[11px] text-muted-foreground">
                                {message.senderName} · {message.senderRole}
                              </span>
                            )}
                            <div
                              className={cn(
                                "max-w-[86%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap shadow-xs sm:max-w-[72%]",
                                message.mine
                                  ? "rounded-br-md bg-primary text-primary-foreground"
                                  : "rounded-bl-md border border-border bg-background text-foreground"
                              )}
                            >
                              {message.content}
                            </div>
                            <span className="px-1 text-[11px] text-muted-foreground tabular-nums">
                              {message.timeLabel}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <form
                    className="flex flex-col gap-2 border-t border-border bg-background px-4 py-3"
                    onSubmit={(event) => void handleSend(event)}
                  >
                    {sendError === undefined ? null : (
                      <Alert tone="error" data-testid="chat-send-error">
                        {sendError}
                      </Alert>
                    )}
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label="选择成员 / 部门 @ 指派"
                        title="选择成员 / 部门 @ 指派"
                        data-testid="chat-mention"
                        onClick={() =>
                          toast({
                            title: "选择成员 / 部门 @ 指派",
                            description: "在消息中输入 @ 可指派对应部门或责任人。"
                          })
                        }
                      >
                        <AtSign className="size-4" strokeWidth={1.7} />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label="上传单据 / 凭证附件"
                        title="上传单据 / 凭证附件"
                        data-testid="chat-attach"
                        onClick={() =>
                          toast({
                            title: "上传单据 / 凭证附件",
                            description: "附件上传暂未接入，当前为占位提示。"
                          })
                        }
                      >
                        <Paperclip className="size-4" strokeWidth={1.7} />
                      </Button>
                      <Input
                        value={draft}
                        onChange={(event) => {
                          setDraft(event.target.value)
                          setSendError(undefined)
                        }}
                        placeholder="输入消息，@ 可指派对应部门…"
                        aria-label="输入消息"
                        data-testid="chat-message-input"
                        className="flex-1"
                      />
                      <Button
                        type="submit"
                        data-testid="chat-send"
                        disabled={
                          draft.trim().length === 0 || sendMutation.isPending || currentId === undefined
                        }
                      >
                        {sendMutation.isPending ? (
                          <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                        ) : (
                          <Send className="size-4" strokeWidth={1.7} />
                        )}
                        发送
                      </Button>
                    </div>
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      消息发送后将同步到关联单据与协同留痕；输入框内按 Enter 可直接发送。
                    </p>
                  </form>
                </>
              )}
            </div>
          </div>
        </Card>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (open) setDialogOpen(true)
          else closeDialog()
        }}
      >
        <DialogContent
          data-testid="chat-conversation-dialog"
          className="max-h-[88vh] w-[calc(100vw-2rem)] max-w-lg overflow-y-auto"
        >
          <form className="flex flex-col gap-4" onSubmit={(event) => void handleCreateSubmit(event)}>
            <DialogHeader>
              <DialogTitle>新建会话</DialogTitle>
              <DialogDescription>
                发起部门群、协作会话、私聊或公告通知；创建后自动选中新会话，可立即发送消息。
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="会话类型"
                htmlFor="chat-conversation-kind"
                hint="群聊为部门群；协作用于跨部门单据协同；公告用于通知发布。"
              >
                <Select
                  id="chat-conversation-kind"
                  data-testid="chat-conversation-kind"
                  value={newKind}
                  onChange={(event) => {
                    setNewKind(event.target.value)
                    setDialogError(undefined)
                  }}
                >
                  {KIND_OPTIONS.map((kind) => (
                    <option key={kind} value={kind}>
                      {kind}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="会话标题" htmlFor="chat-conversation-title">
                <Input
                  id="chat-conversation-title"
                  data-testid="chat-conversation-title"
                  value={newTitle}
                  maxLength={40}
                  placeholder="例如：订单交付协同群"
                  onChange={(event) => {
                    setNewTitle(event.target.value)
                    setDialogError(undefined)
                  }}
                />
              </Field>
            </div>
            {dialogError === undefined ? null : (
              <Alert tone="error" data-testid="chat-conversation-error">
                {dialogError}
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={closeDialog}
                disabled={createConversationMutation.isPending}
              >
                取消
              </Button>
              <Button
                type="submit"
                data-testid="chat-conversation-submit"
                disabled={createConversationMutation.isPending}
              >
                {createConversationMutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                ) : null}
                {createConversationMutation.isPending ? "创建中…" : "创建会话"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
