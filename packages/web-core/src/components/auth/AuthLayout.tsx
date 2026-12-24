import type { ReactNode } from "react"
import { AuthCover, type AuthCoverVariant } from "./AuthCover"

export interface AuthLayoutProps {
  readonly variant: AuthCoverVariant
  readonly children: ReactNode
}

export const AuthLayout = ({ variant, children }: AuthLayoutProps) => {
  return (
    <div className="flex h-dvh w-dvw overflow-hidden" data-testid="login-page">
      <div className="relative hidden flex-1 items-center justify-center overflow-hidden bg-[linear-gradient(180deg,#0D2040_0%,#08172D_42%,#040A16_100%)] lg:flex">
        <AuthCover variant={variant} />
      </div>
      <div className="flex h-full w-full flex-col overflow-y-auto border-l border-border bg-background lg:w-[584px] lg:shrink-0">
        <div className="flex flex-1 flex-col px-8 pt-8 pb-8 lg:px-14 lg:pt-12 lg:pb-12">
          {children}
        </div>
      </div>
    </div>
  )
}
