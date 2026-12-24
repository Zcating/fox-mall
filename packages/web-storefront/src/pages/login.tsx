import { AuthLayout, AuthLoginPanel } from "@fox-mall/web-core"
import { Link, useNavigate } from "@tanstack/react-router"

export const LoginPage = () => {
  const navigate = useNavigate()
  return (
    <AuthLayout variant="storefront">
      <AuthLoginPanel
        variant="storefront"
        appName="fox-mall 商城"
        title="欢迎来到 fox-mall 商城"
        description="登录后即可管理购物车、收藏、收货地址与订单，多店好物一站购齐。"
        demoHint="测试消费者：13800000000 / Abcd1234；也可使用注册时填写的邮箱与密码登录，还没有账号可前往注册页创建消费者账号。"
        footer={
          <p className="text-muted-foreground">
            还没有账号？
            <Link
              to="/register"
              className="font-medium text-foreground underline underline-offset-4 transition-colors hover:text-[#1D4ED8]"
            >
              立即注册
            </Link>
          </p>
        }
        onSuccess={() => {
          void navigate({ to: "/", replace: true })
        }}
      />
    </AuthLayout>
  )
}
