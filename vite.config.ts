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
      // Two pages: the landing page at / and the mesh itself at /app/
      input: { landing: here("./index.html"), app: here("./app/index.html") },
    },
  },
  server: {
    port: 3000,
    // The NestJS API, started alongside by `npm run dev`.
    proxy: { "/api": `http://127.0.0.1:${process.env.API_PORT ?? 3001}` },
  },
});
