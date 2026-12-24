import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/archivo/wdth.css";
import "@/styles/brand.css";
import "@/landing/landing.css";
import { Technology } from "./Technology";
import { Shell } from "./Shell";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Shell><Technology /></Shell>
  </StrictMode>
);
