import { readFile, writeFile } from "node:fs/promises";
import { createServer, defineConfig, type Connect, type HtmlTagDescriptor, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { fileURLToPath, URL } from "node:url";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const alias = { "@": here("./src") };

/** The first 3D scene of each page, and the still picture that stands in for it. */
const FIRST: Record<string, { scene: string; poster?: string; tall?: string }> = {
  "/index.html": { scene: "three/story.ts", poster: "hero", tall: "(max-aspect-ratio: 1/1)" },
  "/about/index.html": { scene: "three/portrait.ts", poster: "about", tall: "(max-width: 900px)" },
  "/technology/index.html": { scene: "three/stack.ts", poster: "stack", tall: "(max-width: 900px)" },
  "/app/index.html": { scene: "three/meshmap.ts" },
};

/**
 * Tell the browser about a page's 3D code, picture and font in the HTML itself. Otherwise it finds the
 * 3D code only after the page's own code has loaded and run, which a phone on a slow network waits for.
 */
function earlyStart(): Plugin {
  return {
    name: "early-start",
    transformIndexHtml: {
      order: "post",
      handler(html, { path, bundle }) {
        const tags: HtmlTagDescriptor[] = [];
        const link = (attrs: Record<string, string | boolean>) => tags.push({ tag: "link", attrs, injectTo: "head-prepend" });
        const first = FIRST[path];
        if (first?.poster) {
          const image = { rel: "preload", as: "image", type: "image/webp", fetchpriority: "high" };
          link({ ...image, href: `/posters/${first.poster}-tall.webp`, media: first.tall! });
          link({ ...image, href: `/posters/${first.poster}-wide.webp`, media: `not all and ${first.tall}` });
        }
        const files = Object.values(bundle ?? {});
        for (const font of files.filter((f) => /poppins-latin-(200|400|700)-normal.*woff2$/.test(f.fileName))) link({ rel: "preload", as: "font", type: "font/woff2", crossorigin: true, href: `/${font.fileName}` });
        const start = first && files.find((f) => f.type === "chunk" && f.moduleIds.some((id) => id.endsWith(first.scene)));
        const seen = new Set<string>();
        const add = (name: string) => {
          const chunk = bundle?.[name];
          if (seen.has(name) || chunk?.type !== "chunk") return;
          seen.add(name);
          if (!html.includes(name)) link({ rel: "modulepreload", crossorigin: true, fetchpriority: "low", href: `/${name}` });
          chunk.imports.forEach(add);
        };
        if (start) add(start.fileName);
        return tags;
      },
    },
  };
}

/**
 * Put each public page's HTML into the built files, so the words and the still picture are on screen
 * before any code has run. React then takes over what is already there.
 */
function drawnPages(): Plugin {
  let out = "dist";
  return {
    name: "drawn-pages",
    apply: "build",
    configResolved(config) { out = config.build.outDir; },
    async closeBundle() {
      const server = await createServer({
        // A cache of its own: sharing one would break a dev server that is running at the same time.
        configFile: false, cacheDir: "node_modules/.vite-drawn", plugins: [react()], resolve: { alias }, appType: "custom", logLevel: "error",
        server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true },
      });
      try {
        const { draw } = (await server.ssrLoadModule("/src/pages/drawn.tsx")) as { draw: () => [string, string][] };
        for (const [name, html] of draw()) {
          const file = resolve(out, name), page = await readFile(file, "utf8");
          if (!page.includes('<div id="root"></div>')) throw new Error(`${name} has no empty root to fill`);
          await writeFile(file, page.replace('<div id="root"></div>', () => `<div id="root">${html}</div>`));
        }
      } finally {
        await server.close();
      }
    },
  };
}

/** Every screen of the dashboard has its own address, and all of them are one page. vercel.json does the same online. */
function dashboardAddresses(): Plugin {
  const serve = (server: { middlewares: Connect.Server }) => {
    server.middlewares.use((req, _res, next) => {
      if (req.url && /^\/app(?!\/index\.html)(\/|\?|$)/.test(req.url)) req.url = "/app/index.html";
      next();
    });
  };
  return { name: "dashboard-addresses", configureServer: serve, configurePreviewServer: serve };
}

export default defineConfig({
  plugins: [dashboardAddresses(), react(), earlyStart(), drawnPages()],
  resolve: {
    alias,
  },
  build: {
    rollupOptions: {
      // The landing page at /, the mesh itself at /app/, and the pages around them.
      input: {
        landing: here("./index.html"), app: here("./app/index.html"),
        about: here("./about/index.html"), news: here("./news/index.html"),
        technology: here("./technology/index.html"), whitepaper: here("./whitepaper/index.html"),
        privacy: here("./privacy/index.html"), terms: here("./terms/index.html"),
      },
    },
  },
  server: {
    port: 3000,
    // The NestJS API, started alongside by `npm run dev`.
    proxy: { "/api": `http://127.0.0.1:${process.env.API_PORT ?? 3001}` },
  },
});
