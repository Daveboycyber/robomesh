import { useEffect, type ReactNode } from "react";
import { Dock } from "./Dock";
import { BackToTop, Footer } from "./Footer";
import "./dock.css";

export { GITHUB } from "./Footer";

/** The menu and footer around every public page. */
export function Shell({ children }: { children: ReactNode }) {
  // The page is drawn after it loads, so the browser cannot jump to a section named in the address by itself.
  useEffect(() => {
    const target = location.hash && document.getElementById(location.hash.slice(1));
    if (target) target.scrollIntoView({ behavior: "instant" });
  }, []);

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <Dock />
      <main id="main">{children}</main>
      <Footer />
      <BackToTop />
    </>
  );
}
