import type { CSSProperties } from "react"
import operatorArt from "../../assets/auth-cover-art-operator.svg?raw"
import tenantArt from "../../assets/auth-cover-art-tenant.svg?raw"

const FONT_FAMILY =
  '"PingFang SC","Microsoft YaHei","Noto Sans SC","Source Han Sans SC",system-ui,sans-serif'
const BRAND_STRIP =
  "linear-gradient(90deg in srgb-linear,#3B82F6 0%,#1C9ED4 50%,#0E9F9B 100%)"
const HEADLINE_FILL =
  "linear-gradient(180deg in srgb-linear,#FFFFFF 0%,#E4F1FF 55%,#B4D5FF 100%)"
const EDGE_FADE =
  "linear-gradient(to right, transparent, black 32px, black calc(100% - 32px), transparent)"

const u = (value: number) => `${((value / 738) * 100).toFixed(4)}cqw`

const textAt = (left: number, baseline: number, size: number): CSSProperties => ({
  position: "absolute",
  left: u(left),
  top: u(baseline - size * 0.885),
  fontSize: u(size),
  lineHeight: 1,
  whiteSpace: "nowrap"
})

const stripAt = (
  left: number,
  top: number,
  width: number,
  height: number,
  opacity = 1
): CSSProperties => ({
  position: "absolute",
  left: u(left),
  top: u(top),
  width: u(width),
  height: u(height),
  borderRadius: u(height / 2),
  background: BRAND_STRIP,
  opacity
})

interface CoverCopy {
  readonly art: string
  readonly logoTop: number
  readonly brandBaseline: number
  readonly stripOneTop: number
  readonly stripTwoTop: number
  readonly headlineBaseline: number
  readonly descriptionBaseline: number
  readonly brand: string
  readonly headline: string
  readonly description: string
  readonly footer: string
}

const COVERS: Record<"operator" | "tenant" | "storefront", CoverCopy> = {
  operator: {
    art: operatorArt,
    logoTop: 35,
    brandBaseline: 65.5,
    stripOneTop: 74.4,
    stripTwoTop: 96,
    headlineBaseline: 152,
    descriptionBaseline: 190,
    brand: "fox-mall · 多商户电商平台",
    headline: "全局一屏，尽在掌握",
    description: "商户、商品、订单与经营数据，管理端统一掌控。",
    footer: "fox-mall"
  },
  tenant: {
    art: tenantArt,
    logoTop: 40,
    brandBaseline: 70.5,
    stripOneTop: 79.4,
    stripTwoTop: 101,
    headlineBaseline: 157,
    descriptionBaseline: 195,
    brand: "fox-mall · 多商户电商平台",
    headline: "开店卖货，就这么简单",
    description: "商家入驻、商品上架、订单履约与结算，一站式完成。",
    footer: "fox-mall"
  },
  storefront: {
    art: tenantArt,
    logoTop: 40,
    brandBaseline: 70.5,
    stripOneTop: 79.4,
    stripTwoTop: 101,
    headlineBaseline: 157,
    descriptionBaseline: 195,
    brand: "fox-mall · 品质商城",
    headline: "好物精选，一站购齐",
    description: "多店好物、安心下单、售后无忧，一站完成购物全流程。",
    footer: "fox-mall"
  }
}

export type AuthCoverVariant = keyof typeof COVERS

export const AuthCover = ({ variant }: { readonly variant: AuthCoverVariant }) => {
  const copy = COVERS[variant]
  return (
    <div className="flex h-full w-full items-center justify-center" style={{ containerType: "size" }}>
      <div
        className="relative aspect-[738/900]"
        style={{ containerType: "inline-size", width: "min(100cqw, calc(100cqh * 738 / 900))" }}
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 [&>svg]:block [&>svg]:h-full [&>svg]:w-full"
          style={{ maskImage: EDGE_FADE, WebkitMaskImage: EDGE_FADE }}
          dangerouslySetInnerHTML={{ __html: copy.art }}
        />
        <div className="absolute inset-0" style={{ fontFamily: FONT_FAMILY, color: "#EEF5FF" }}>
          <div
            style={{
              position: "absolute",
              left: u(51),
              top: u(copy.logoTop),
              width: u(48),
              height: u(48),
              borderRadius: u(13.5),
              background: "linear-gradient(135deg in srgb-linear,#3B82F6 0%,#0E9F9B 100%)",
              border: `${u(1)} solid rgba(255,255,255,0.28)`,
              boxShadow: `0 ${u(13)} ${u(14)} ${u(2)} rgba(59,130,246,0.55)`
            }}
          >
            <div
              style={{
                position: "absolute",
                left: u(1.4),
                top: u(1.4),
                width: u(45.2),
                height: u(19),
                borderRadius: u(10.5),
                background: "rgba(255,255,255,0.14)"
              }}
            />
            <span
              style={{
                ...textAt(0, 32.8, 27),
                left: 0,
                right: 0,
                textAlign: "center",
                fontWeight: 700,
                color: "#FFFFFF"
              }}
            >
              狐
            </span>
          </div>
          <span
            style={{
              ...textAt(113, copy.brandBaseline, 18),
              fontWeight: 600,
              letterSpacing: u(0.6)
            }}
          >
            {copy.brand}
          </span>
          <div style={stripAt(113, copy.stripOneTop, 38, 2.6)} />
          <div style={stripAt(52, copy.stripTwoTop, 44, 3.4)} />
          <p
            style={{
              ...textAt(50, copy.headlineBaseline, 43),
              margin: 0,
              fontWeight: 700,
              letterSpacing: u(1.2),
              backgroundImage: HEADLINE_FILL,
              WebkitBackgroundClip: "text",
              backgroundClip: "text",
              color: "transparent"
            }}
          >
            {copy.headline}
          </p>
          <p
            style={{
              ...textAt(51, copy.descriptionBaseline, 16),
              margin: 0,
              fontWeight: 400,
              letterSpacing: u(0.3),
              color: "#A6BCD9"
            }}
          >
            {copy.description}
          </p>
          <div style={stripAt(52, 846, 22, 2.6, 0.85)} />
          <span
            style={{
              ...textAt(82, 852, 12.5),
              fontWeight: 500,
              letterSpacing: u(3),
              color: "#8AA2C2"
            }}
          >
            {copy.footer}
          </span>
        </div>
      </div>
    </div>
  )
}
