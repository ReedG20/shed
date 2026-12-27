import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

const policy = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: shed:",
  "media-src shed:",
  "font-src 'self' data:",
  "connect-src 'self' shed: data:",
].join("; ")

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    tailwindcss(),
    {
      // The store and player keep state in their modules. Swapping one in
      // place would leave two, so reload and let the store resume.
      name: "shed-reload",
      apply: "serve",
      hotUpdate({ file }) {
        if (this.environment.name !== "client" || !/\/src\/.*\.ts$/.test(file))
          return
        this.environment.hot.send({ type: "full-reload" })
        return []
      },
    },
    {
      // Vite's dev client needs inline scripts, so only builds get the policy.
      name: "shed-csp",
      apply: "build",
      transformIndexHtml: () => [
        {
          tag: "meta",
          attrs: { "http-equiv": "Content-Security-Policy", content: policy },
          injectTo: "head-prepend",
        },
      ],
    },
  ],
  build: { chunkSizeWarningLimit: 9000 },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
})
