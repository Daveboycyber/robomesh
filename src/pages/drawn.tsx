import { StrictMode, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { Landing } from "@/landing/Landing";
import { About } from "./About";
import { News } from "./News";
import { Privacy } from "./Privacy";
import { Shell } from "./Shell";
import { Technology } from "./Technology";
import { Terms } from "./Terms";
import { Whitepaper } from "./Whitepaper";

/* Used only while building: every public page as HTML, so its words and pictures show before any code runs. */
const PAGES: Record<string, ReactNode> = {
  "index.html": <Landing />,
  "about/index.html": <Shell><About /></Shell>,
  "news/index.html": <Shell><News /></Shell>,
  "privacy/index.html": <Shell><Privacy /></Shell>,
  "technology/index.html": <Shell><Technology /></Shell>,
  "terms/index.html": <Shell><Terms /></Shell>,
  "whitepaper/index.html": <Shell><Whitepaper /></Shell>,
};

export const draw = () => Object.entries(PAGES).map(([file, page]) => {
  // The menu marks the page it is on.
  (globalThis as { location?: unknown }).location = { pathname: `/${file.replace("index.html", "")}` };
  return [file, renderToString(<StrictMode>{page}</StrictMode>)] as const;
});
