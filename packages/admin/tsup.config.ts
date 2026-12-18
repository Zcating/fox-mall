import { defineConfig } from "tsup";

export default defineConfig({
  clean: true,
  dts: true,
  entry: ["src/index.ts", "src/index.css", 'src/pages/index.ts'],
  format: ["esm"],
  loader: { ".svg": "text" },
  // Kept external so the host app bundles Medusa's fonts; Tailwind would inline it
  // and lose the relative font URLs.
  banner: { css: '@import "@medusajs/dashboard/css";' },
  external: ["react", "react-dom", "react-router-dom", "virtual:fox-mall/config", "virtual:fox-mall/routes", "virtual:fox-mall/menu-items", "virtual:fox-mall/i18n", "virtual:fox-mall/widgets", "virtual:fox-mall/navigation", "virtual:fox-mall/custom-fields", "virtual:fox-mall/layouts", "virtual:fox-mall/preferences"],
});
