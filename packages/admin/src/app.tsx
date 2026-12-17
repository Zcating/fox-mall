import { customRoutes } from "virtual:fox-mall/routes";
import widgets from "virtual:fox-mall/widgets";
import navigation from "virtual:fox-mall/navigation";
import customFields from "virtual:fox-mall/custom-fields";
import layouts from "virtual:fox-mall/layouts";
import preferences from "virtual:fox-mall/preferences";
import { HelmetProvider } from "react-helmet-async";
import { QueryClientProvider } from "@tanstack/react-query";
import { ExtensionProvider, resolveRouteOverrides } from "@fox-mall/dashboard-shared";
import { FeatureFlagProvider, ThemeProvider } from "./providers";
import { I18nProvider, Toaster, TooltipProvider } from "@medusajs/ui";
import { ReducedMotionConfig } from "@animate-ui/react/utils/motion";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { I18n } from "./components/utilities/i18n";
import { getRouteMap } from "./get-route-map";
import { createRouteMap, getRoutesByType } from "./utils/routes";
import { useMemo } from "react";
import { queryClient } from "./lib/query-client";

export default function App() {
  const routes = useMemo(() => {
    const resolved = resolveRouteOverrides(customRoutes);
    return {
      settingsRoutes: createRouteMap(getRoutesByType(resolved, "settings")),
      mainRoutes: createRouteMap(getRoutesByType(resolved, "main")),
      publicRoutes: createRouteMap(getRoutesByType(resolved, "public")),
    };
  }, []);

  return (
    <ReducedMotionConfig>
      <TooltipProvider>
        <HelmetProvider>
          <QueryClientProvider client={queryClient}>
            <ThemeProvider>
              <FeatureFlagProvider>
                <ExtensionProvider
                  widgets={widgets}
                  navigation={navigation}
                  customFields={customFields}
                  layouts={layouts}
                  preferences={preferences}
                >
                  <I18n />
                  <I18nProvider>
                    <RouterProvider
                      router={createBrowserRouter(getRouteMap(routes), {
                        basename: __BASE__,
                      })}
                    />
                  </I18nProvider>
                  <Toaster />
                </ExtensionProvider>
              </FeatureFlagProvider>
            </ThemeProvider>
          </QueryClientProvider>
        </HelmetProvider>
      </TooltipProvider>
    </ReducedMotionConfig>
  );
}
