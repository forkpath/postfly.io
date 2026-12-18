import path from 'node:path'

import { devtools } from '@tanstack/devtools-vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'

import tailwindcss from '@tailwindcss/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import svgr from 'vite-plugin-svgr'

export default defineConfig(({ command }) => {
  return {
    // 打包后的界面在 app://postfly 下，/api 由主进程转发，所以界面里一律用同源的相对地址；
    // 服务端地址只编进主进程（vite.main.config.ts）。
    define: command === 'build' ? { 'import.meta.env.VITE_API_ENDPOINT': JSON.stringify('') } : {},
    root: path.resolve(import.meta.dirname, 'src/renderer'),
    envDir: path.resolve(import.meta.dirname, '../..'),
    base: './',
    server: {
      port: parseInt(process.env.DESKTOP_PORT as string, 10) || 4200,
      strictPort: true,
      host: 'localhost',
      // Same reason as apps/web: with the devtools plugin piping the console, Vite's own
      // forwarding (switched on when a coding agent starts the server) makes errors echo forever.
      forwardConsole: false,
      proxy: {
        '/api': {
          target: 'http://localhost:8000',
          changeOrigin: true,
          rewrite: p => p.replace(/^\/api/, '/api')
        }
      }
    },
    resolve: { tsconfigPaths: true },
    plugins: [
      devtools(),
      // SVG as React components - 使用 ?react 后缀
      svgr({
        svgrOptions: {
          exportType: 'default',
          ref: true,
          svgo: true,
          titleProp: true
        }
      }),
      tanstackRouter({
        target: 'react',
        autoCodeSplitting: true,
        routesDirectory: path.resolve(import.meta.dirname, 'src/renderer/routes'),
        generatedRouteTree: path.resolve(import.meta.dirname, 'src/renderer/routeTree.gen.ts')
      }),
      viteReact(),
      tailwindcss()
    ],
    build: {
      outDir: path.resolve(import.meta.dirname, '.vite/renderer'),
      emptyOutDir: true
    },
    clearScreen: false
  }
})
