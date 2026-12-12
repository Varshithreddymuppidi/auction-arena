import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [react()],
    define: {
      __POSTHOG_KEY__: JSON.stringify(env.POSTHOG_KEY || ''),
      __POSTHOG_HOST__: JSON.stringify(env.POSTHOG_HOST || ''),
      __SENTRY_DSN__: JSON.stringify(env.SENTRY_DSN || ''),
    },
    server: {
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:3001',
          changeOrigin: true,
        },
        '/ws': {
          target: 'ws://127.0.0.1:3001',
          ws: true,
          changeOrigin: true,
        },
      },
    },
  }
})
