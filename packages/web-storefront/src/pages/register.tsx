import { useState, type FormEvent } from "react"
import { useMutation } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { Loader2, UserPlus } from "lucide-react"
import {
  Alert,
  AuthLayout,
  Button,
  Field,
  Input,
  expectData,
  messageOfError,
  useSession
} from "@fox-mall/web-core"
import { api } from "@/app-services"

interface RegisterInput {
  readonly email: string
  readonly name: string
  readonly password: string
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const validateRegister = (email: string, name: string, password: string): string | undefined => {
  if (!EMAIL_PATTERN.test(email)) return "请输入有效的邮箱地址。"
  if (name.length === 0) return "请输入昵称。"
  if (password.length < 6) return "密码长度至少为 6 位。"
  return undefined
}

export const RegisterPage = () => {
  const navigate = useNavigate()
  const { login } = useSession()
  const [email, setEmail] = useState("")
  const [name, setName] = useState("")
  const [password, setPassword] = useState("")
  const [formError, setFormError] = useState<string | undefined>(undefined)
  const [submitting, setSubmitting] = useState(false)

  const registerMutation = useMutation({
    mutationFn: async (input: RegisterInput) =>
      expectData(await api.POST("/storefront/auth/register", { body: input }))
  })

  const clearError = (): void => {
    if (formError !== undefined) setFormError(undefined)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (submitting) return
    const trimmedEmail = email.trim()
    const trimmedName = name.trim()
    const validation = validateRegister(trimmedEmail, trimmedName, password)
    if (validation !== undefined) {
      setFormError(validation)
      return
    }
    setFormError(undefined)
    setSubmitting(true)
    try {
      await registerMutation.mutateAsync({ email: trimmedEmail, name: trimmedName, password })
      await login(trimmedEmail, password)
      void navigate({ to: "/", replace: true })
    } catch (caught) {
      setFormError(messageOfError(caught))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout variant="storefront">
      <div className="flex h-full flex-col">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex size-[34px] items-center justify-center rounded-[10px] bg-linear-to-br from-[#3B82F6] to-[#0E9F9B] text-[15px] font-bold text-white"
          >
            狐
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold leading-tight tracking-[.2px]">fox-mall 商城</p>
            <p className="text-[11px] text-muted-foreground">fox-mall · 商城</p>
          </div>
        </div>

        <div className="mt-12 mb-6">
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">创建商城账号</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            注册后即可收藏好物、管理购物车与地址簿，并随时查看订单进度。
          </p>
        </div>

        <form className="flex flex-col gap-4" noValidate onSubmit={(event) => void handleSubmit(event)}>
          <Field label="邮箱" htmlFor="register-email">
            <Input
              id="register-email"
              name="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="name@example.com"
              data-testid="register-email-input"
              value={email}
              disabled={submitting}
              onChange={(event) => {
                setEmail(event.target.value)
                clearError()
              }}
            />
          </Field>
          <Field label="昵称" htmlFor="register-name">
            <Input
              id="register-name"
              name="name"
              autoComplete="nickname"
              placeholder="用于展示的评价昵称"
              data-testid="register-name-input"
              value={name}
              disabled={submitting}
              onChange={(event) => {
                setName(event.target.value)
                clearError()
              }}
            />
          </Field>
          <Field label="密码" htmlFor="register-password" hint="至少 6 位字符，请妥善保管">
            <Input
              id="register-password"
              name="password"
              type="password"
              autoComplete="new-password"
              placeholder="请设置登录密码"
              data-testid="register-password-input"
              value={password}
              disabled={submitting}
              onChange={(event) => {
                setPassword(event.target.value)
                clearError()
              }}
            />
          </Field>

          {formError === undefined ? null : (
            <Alert tone="error" data-testid="register-error">
              {formError}
            </Alert>
          )}

          <Button
            type="submit"
            size="lg"
            className="mt-1 w-full rounded-full bg-linear-to-r from-[#3B82F6] to-[#0E9F9B] text-white shadow-[0_12px_24px_-14px_rgba(59,130,246,0.85)] hover:opacity-90"
            disabled={submitting}
            data-testid="register-submit-button"
          >
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" strokeWidth={1.7} />
                注册中…
              </>
            ) : (
              <>
                <UserPlus className="size-4" strokeWidth={1.7} />
                注册并登录
              </>
            )}
          </Button>
        </form>

        <div className="mt-5 rounded-lg border border-border bg-muted/50 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
          <span className="font-medium text-foreground">温馨提示：</span>
          注册成功后会自动登录并返回商城首页；收货地址可在登录后于「地址簿」中维护。
        </div>

        <div className="mt-auto pt-8 text-sm">
          <p className="text-muted-foreground">
            已有账号？
            <Link
              to="/login"
              className="font-medium text-foreground underline underline-offset-4 transition-colors hover:text-[#1D4ED8]"
            >
              返回登录
            </Link>
          </p>
        </div>
      </div>
    </AuthLayout>
  )
}
