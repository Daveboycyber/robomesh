import { StrictMode, type ReactNode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import "@fontsource-variable/archivo/wdth.css";
import "@/styles/brand.css";
import "@/landing/landing.css";

/** Bring a page to life. The built pages arrive already drawn (see vite.config.ts); in development they start empty. */
export function mount(page: ReactNode) {
  const root = document.getElementById("root")!;
  const app = <StrictMode>{page}</StrictMode>;
  if (root.hasChildNodes()) hydrateRoot(root, app);
  else createRoot(root).render(app);
}
