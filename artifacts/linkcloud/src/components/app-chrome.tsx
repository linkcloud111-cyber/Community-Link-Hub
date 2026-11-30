import React, { useEffect, useRef, useState } from "react";
import AnnouncementBanner from "@/components/announcement-banner";
import Navbar from "@/components/navbar";
import { cn } from "@/lib/utils";

/**
 * Unified sticky frozen top chrome (`#app-chrome`):
 * - Always renders AnnouncementBanner > Navbar inside one opaque sticky container
 * - Respects env(safe-area-inset-top)
 * - Measures live rendered height and updates --chrome-h on :root via ResizeObserver
 * - Adds subtle elevation shadow when scrolled past 4px
 */
export function AppChrome() {
  const chromeRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [hasContent, setHasContent] = useState(true);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 4);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const el = chromeRef.current;
    if (!el || typeof document === "undefined") return;

    const updateHeight = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      document.documentElement.style.setProperty("--chrome-h", `${h}px`);
      setHasContent(h > 2);
    };

    updateHeight();

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(() => updateHeight());
      observer.observe(el);
      return () => {
        observer.disconnect();
      };
    }

    window.addEventListener("resize", updateHeight);
    return () => window.removeEventListener("resize", updateHeight);
  }, []);

  return (
    <div
      id="app-chrome"
      ref={chromeRef}
      style={{ paddingTop: "env(safe-area-inset-top)" }}
      className={cn(
        "sticky top-0 z-50 w-full bg-background transition-shadow duration-200",
        hasContent ? "border-b border-border" : "",
        scrolled && hasContent ? "shadow-sm" : ""
      )}
    >
      <AnnouncementBanner />
      <Navbar />
    </div>
  );
}

export default AppChrome;
