import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const apiTarget: string = process.env["VITE_API_PROXY_TARGET"] ?? "http://127.0.0.1:8010"
const port = Number(process.env["FOX_STOREFRONT_PORT"] ?? "8013")

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src")
    }
  },
  server: {
    port,
    strictPort: true,
    proxy: {
      "/api": {
        target: apiTarget,
        changeOrigin: true,
        rewrite: (requestPath) => requestPath.replace(/^\/api/, "")
      }
    }
  },
  preview: {
    port,
    strictPort: true
  }
})
