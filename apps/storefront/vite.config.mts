import path from 'node:path'

import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    tanstackStart({
      srcDirectory: 'src',
      router: {
        routesDirectory: './routes',
        routeFileIgnorePattern: '\\.(test|spec)\\.[jt]sx?$',
      },
    }),
    viteReact(),
    nitro(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
    },
  },
  server: {
    port: Number(process.env.PORT ?? 3001),
  },
})
