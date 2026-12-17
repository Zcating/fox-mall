import { IconButton, clx } from "@medusajs/ui"
import * as DropdownMenu from "@animate-ui/react/primitives/radix-ui/dropdown-menu"

import { EllipsisHorizontal } from "@medusajs/icons"
import type { Permission } from "@fox-mall/dashboard-sdk"
import { PropsWithChildren, ReactNode, useContext, useMemo } from "react"
import { useTranslation } from "react-i18next"
import { Link } from "react-router-dom"
import { ConditionalTooltip } from "../conditional-tooltip"
import { useDocumentDirection } from "../../../hooks/use-document-direction"
import { applyActionPermissions } from "../../../permissions/action-permissions"
import { PermissionsContext } from "../../../permissions/permissions-context"

const CONTENT_CLASSES =
  "bg-ui-bg-component text-ui-fg-base shadow-elevation-flyout max-h-[var(--radix-popper-available-height)] min-w-[220px] overflow-hidden rounded-lg p-1"

const ITEM_CLASSES =
  "bg-ui-bg-component text-ui-fg-base txt-compact-small relative flex cursor-pointer select-none items-center rounded-md px-2 py-1.5 outline-hidden transition-colors focus-visible:bg-ui-bg-component-hover focus:bg-ui-bg-component-hover active:bg-ui-bg-component-hover data-[disabled]:text-ui-fg-disabled data-[disabled]:pointer-events-none"

const SEPARATOR_CLASSES =
  "bg-ui-border-component border-t-ui-border-menu-top border-b-ui-border-menu-bot -mx-1 my-1 h-0.5 border-b border-t"

export type Action = {
  icon: ReactNode
  label: string
  disabled?: boolean
  /**
   * Optional tooltip to display when a disabled action is hovered.
   */
  disabledTooltip?: string | ReactNode
  /**
   * Permission(s) of the endpoint this action calls. An actor who lacks it
   * gets the action disabled with a tooltip.
   */
  permission?: Permission | Permission[]
  /** If true, ALL `permission` entries are required. Defaults to ANY. */
  requireAll?: boolean
} & (
  | {
      to: string
      onClick?: never
    }
  | {
      onClick: () => void
      to?: never
    }
)

export type ActionGroup = {
  actions: Action[]
}

type ActionMenuProps = PropsWithChildren<{
  groups: ActionGroup[]
  variant?: "transparent" | "primary"
}>

export const ActionMenu = ({
  groups: declaredGroups,
  variant = "transparent",
  children,
}: ActionMenuProps) => {
  const direction = useDocumentDirection()
  const { t } = useTranslation()
  // Read the context directly rather than through `usePermissions`, which
  // throws: this menu also renders on public routes that mount no provider.
  const permissions = useContext(PermissionsContext)

  const groups = useMemo(
    () =>
      applyActionPermissions(
        declaredGroups,
        permissions,
        t("permissions.accessDenied.action")
      ),
    [declaredGroups, permissions, t]
  )
  const inner = children ?? (
    <IconButton size="small" variant={variant}>
      <EllipsisHorizontal />
    </IconButton>
  )

  return (
    <DropdownMenu.Root dir={direction}>
      <DropdownMenu.Trigger asChild>{inner}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className={CONTENT_CLASSES}>
          {groups.map((group, index) => {
            if (!group.actions.length) {
              return null
            }

            const isLast = index === groups.length - 1

            return (
              <DropdownMenu.Group key={index}>
                {group.actions.map((action, index) => {
                  const Wrapper = action.disabledTooltip
                    ? ({ children }: { children: ReactNode }) => (
                        <ConditionalTooltip
                          showTooltip={action.disabled}
                          content={action.disabledTooltip}
                          side="right"
                        >
                          <div>{children}</div>
                        </ConditionalTooltip>
                      )
                    : "div"

                  if (action.onClick) {
                    return (
                      <Wrapper key={index}>
                        <DropdownMenu.Item
                          disabled={action.disabled}
                          onClick={(e) => {
                            e.stopPropagation()
                            action.onClick()
                          }}
                          className={clx(
                            ITEM_CLASSES,
                            "[&_svg]:text-ui-fg-subtle flex items-center gap-x-2",
                            {
                              "[&_svg]:text-ui-fg-disabled": action.disabled,
                            }
                          )}
                        >
                          {action.icon}
                          <span>{action.label}</span>
                        </DropdownMenu.Item>
                      </Wrapper>
                    )
                  }

                  return (
                    <Wrapper key={index}>
                      <DropdownMenu.Item
                        className={clx(
                          ITEM_CLASSES,
                          "[&_svg]:text-ui-fg-subtle flex items-center gap-x-2",
                          {
                            "[&_svg]:text-ui-fg-disabled": action.disabled,
                          }
                        )}
                        asChild
                        disabled={action.disabled}
                      >
                        <Link to={action.to} onClick={(e) => e.stopPropagation()}>
                          {action.icon}
                          <span>{action.label}</span>
                        </Link>
                      </DropdownMenu.Item>
                    </Wrapper>
                  )
                })}
                {!isLast && (
                  <DropdownMenu.Separator className={SEPARATOR_CLASSES} />
                )}
              </DropdownMenu.Group>
            )
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
