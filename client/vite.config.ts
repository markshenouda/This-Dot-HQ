import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  plugins: [react()],
  envDir: fileURLToPath(new URL("..", import.meta.url)),
  resolve: {
    alias: {
      "@shared": fileURLToPath(new URL("../shared", import.meta.url)),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
        ws: true,
        rewriteWsOrigin: true,
        configure(proxy) {
          proxy.on("proxyReq", (request, incoming) => {
            const origin = incoming.headers.origin;
            if (
              origin === "http://localhost:5173" ||
              origin === "http://127.0.0.1:5173"
            ) {
              request.setHeader("Origin", "http://127.0.0.1:8787");
            }
          });
        },
      },
      "/health": { target: "http://127.0.0.1:8787", changeOrigin: true },
    },
    strictPort: true,
    host: true,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    assetsInlineLimit: 0,
  },
});
