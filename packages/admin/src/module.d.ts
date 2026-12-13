declare const __BASE__: string
declare const __VENDOR_URL__: string

declare module "virtual:fox-mall/routes" {
    import { Route } from './utils/routes'
    export const customRoutes: Route[]
}

declare module "virtual:fox-mall/config" {
    import { BuiltMercurConfig } from '@fox-mall/dashboard-sdk'
    const config: BuiltMercurConfig
    export default config
}

declare module "virtual:fox-mall/menu-items" {
    import { MenuItem } from './utils/routes'
    const menuItems: { menuItems: MenuItem[] }
    export default menuItems
}

declare module "virtual:fox-mall/i18n" {
    const i18nResources: Record<string, { translation: Record<string, any> }>
    export default i18nResources
}

declare module "virtual:fox-mall/widgets" {
    import { WidgetModule } from '@fox-mall/dashboard-shared'
    const widgets: WidgetModule
    export default widgets
}

declare module "virtual:fox-mall/navigation" {
    import { NavigationModule } from '@fox-mall/dashboard-shared'
    const navigation: NavigationModule
    export default navigation
}

declare module "virtual:fox-mall/custom-fields" {
    import { CustomFieldsModule } from '@fox-mall/dashboard-shared'
    const customFields: CustomFieldsModule
    export default customFields
}

declare module "virtual:fox-mall/layouts" {
    import { LayoutModule } from '@fox-mall/dashboard-shared'
    const layouts: LayoutModule
    export default layouts
}

declare module "virtual:fox-mall/preferences" {
    import { PreferenceModule } from '@fox-mall/dashboard-shared'
    const preferences: PreferenceModule
    export default preferences
}
