import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": here("./src"),
    },
  },
  build: {
    rollupOptions: {
      // The landing page at /, the mesh itself at /app/, and the pages around them.
      input: {
        landing: here("./index.html"), app: here("./app/index.html"),
        about: here("./about/index.html"), news: here("./news/index.html"),
        technology: here("./technology/index.html"), whitepaper: here("./whitepaper/index.html"),
      },
    },
  },
  server: {
    port: 3000,
    // The NestJS API, started alongside by `npm run dev`.
    proxy: { "/api": `http://127.0.0.1:${process.env.API_PORT ?? 3001}` },
  },
});
