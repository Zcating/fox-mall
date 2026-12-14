import { useLocale } from "@/components/providers/Locale/LocaleProvider"
import { localizeHref } from "@/lib/navigation"
import React, { MouseEventHandler } from "react"

type LocalizedClientLinkProps = {
  children?: React.ReactNode
  href: string
  className?: string
  onClick?: MouseEventHandler<HTMLAnchorElement> | undefined
  prefetch?: boolean
  replace?: boolean
  scroll?: boolean
  locale?: string
  passHref?: boolean
  target?: string
  rel?: string
  [x: string]: unknown
}

const LocalizedClientLink = ({
  children,
  href,
  prefetch: _prefetch,
  replace: _replace,
  scroll: _scroll,
  locale: _locale,
  passHref: _passHref,
  ...props
}: LocalizedClientLinkProps) => {
  const locale = useLocale()

  return (
    <a href={localizeHref(href, locale)} {...props}>
      {children}
    </a>
  )
}

export default LocalizedClientLink
