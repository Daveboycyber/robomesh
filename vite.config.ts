import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";
import fs from "node:fs";
import path from "node:path";

function localApiPlugin(): Plugin {
  const apiDir = fileURLToPath(new URL("./api", import.meta.url));
  return {
    name: "robomesh-local-api",
    configureServer(server) {
      server.middlewares.use("/api", async (req, res, next) => {
        const cleanPath = (req.url || "/").split("?")[0].replace(/^\/+/, "");
        if (!cleanPath || cleanPath.startsWith("_") || cleanPath.includes("..")) {
          next();
          return;
        }
        const filePath = path.join(apiDir, `${cleanPath}.js`);
        if (!fs.existsSync(filePath)) {
          res.statusCode = 404;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ ok: false, error: "Not found." }));
          return;
        }

        const chunks: Buffer[] = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", async () => {
          let body: unknown = {};
          if (chunks.length > 0) {
            const raw = Buffer.concat(chunks).toString("utf8");
            try {
              body = raw ? JSON.parse(raw) : {};
            } catch {
              body = {};
            }
          }

          const vercelReq = Object.assign(req, { body });
          const vercelRes = Object.assign(res, {
            status(code: number) {
              res.statusCode = code;
              return vercelRes;
            },
            json(payload: unknown) {
              if (!res.headersSent) {
                res.setHeader("Content-Type", "application/json");
              }
              res.end(JSON.stringify(payload));
              return vercelRes;
            },
          });

          try {
            const mod = await import(`${filePath}?t=${Date.now()}`);
            await mod.default(vercelReq, vercelRes);
          } catch (err) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json");
            res.end(
              JSON.stringify({
                ok: false,
                error: err instanceof Error ? err.message : "Internal server error.",
              })
            );
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), localApiPlugin()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    port: 3000,
  },
});
