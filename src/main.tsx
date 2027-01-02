import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "@fontsource/poppins/400.css";
import "@fontsource/poppins/400-italic.css";
import "@fontsource/poppins/500.css";
import "@fontsource/poppins/600.css";
import "@fontsource/poppins/700.css";
import "@fontsource-variable/archivo/wdth.css";
import "./styles/brand.css";
import "./styles/app.css";
import "./styles/sim-wallet.css";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { loadPi } from "./lib/pi";

// Start early so sign-in is quick; the page never waits for it.
void loadPi();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
