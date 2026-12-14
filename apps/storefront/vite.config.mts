import path from 'node:path'

import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, '')

  for (const [key, value] of Object.entries(env)) {
    if (process.env[key] === undefined) process.env[key] = value
  }

  const publicEnv = Object.fromEntries(
    Object.entries(env)
      .filter(([key]) => key.startsWith('NEXT_PUBLIC_'))
      .map(([key, value]) => [`process.env.${key}`, JSON.stringify(value)]),
  )

  return {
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
    define: publicEnv,
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, 'src'),
      },
    },
    ssr: {
      noExternal: ['@medusajs/ui', 'lodash'],
    },
    server: {
      port: Number(process.env.PORT ?? 3001),
    },
  }
})
