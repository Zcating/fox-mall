import { useState, type FormEvent, type ReactNode } from "react"
import { Loader2, LockKeyhole } from "lucide-react"
import { messageOfError } from "../../api/client"
import { useSession } from "../../auth/SessionProvider"
import { Alert } from "../ui/alert"
import { Button } from "../ui/button"
import { Field, Input } from "../ui/field"

export interface AuthLoginPanelProps {
  readonly variant: "operator" | "tenant" | "storefront"
  readonly appName: string
  readonly title: string
  readonly description: string
  readonly demoHint: ReactNode
  readonly footer?: ReactNode
  readonly onSuccess: () => void
}

const APP_BADGE: Record<"operator" | "tenant" | "storefront", string> = {
  operator: "运营端",
  tenant: "商户端",
  storefront: "商城"
}

export const AuthLoginPanel = ({
  variant,
  appName,
  title,
  description,
  demoHint,
  footer,
  onSuccess
}: AuthLoginPanelProps) => {
  const { login } = useSession()
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | undefined>(undefined)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (username.trim().length === 0 || password.length === 0) {
      setError("请输入账号与密码")
      return
    }
    setSubmitting(true)
    setError(undefined)
    try {
      await login(username.trim(), password)
      onSuccess()
    } catch (caught) {
      setError(messageOfError(caught))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5">
        <span
          aria-hidden="true"
          className="flex size-[34px] items-center justify-center rounded-[10px] bg-linear-to-br from-[#3B82F6] to-[#0E9F9B] text-[15px] font-bold text-white"
        >
          狐
        </span>
        <div className="min-w-0">
          <p className="text-sm font-bold leading-tight tracking-[.2px]">{appName}</p>
          <p className="text-[11px] text-muted-foreground">fox-mall · {APP_BADGE[variant]}</p>
        </div>
      </div>

      <div className="mt-12 mb-6">
        <h1 className="text-2xl font-semibold tracking-[-0.02em]" data-testid="login-title">
          {title}
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground" data-testid="login-hint">
          {description}
        </p>
      </div>

      <form className="flex flex-col gap-4" onSubmit={(event) => void handleSubmit(event)} data-testid="login-form">
        <Field label="账号" htmlFor="login-username">
          <Input
            id="login-username"
            name="username"
            autoComplete="username"
            placeholder="请输入手机号或邮箱"
            data-testid="login-username-input"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
          />
        </Field>
        <Field label="密码" htmlFor="login-password">
          <Input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="请输入密码"
            data-testid="login-password-input"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>

        {error === undefined ? null : (
          <Alert tone="error" data-testid="login-error">
            {error}
          </Alert>
        )}

        <Button type="submit" size="lg" className="mt-1 w-full" disabled={submitting} data-testid="login-submit-button">
          {submitting ? (
            <>
              <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
              登录中…
            </>
          ) : (
            <>
              <LockKeyhole className="size-4" strokeWidth={1.7} />
              登录
            </>
          )}
        </Button>
      </form>

      <div className="mt-5 rounded-lg border border-border bg-muted/50 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
        <span className="font-medium text-foreground">演示提示：</span>
        {demoHint}
      </div>

      {footer === undefined ? null : <div className="mt-auto pt-8 text-sm">{footer}</div>}
    </div>
  )
}
