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
