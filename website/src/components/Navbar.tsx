"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Menu, Moon, Sun, X } from "lucide-react";
import { NovaCompass3D } from "./NovaCompass3D";
import { useNovaTheme } from "./ThemeProvider";

type NavKey = "capabilities" | "architecture" | "showcase" | "docs";

const NAV_ITEMS: Array<{ key: NavKey; href: string; label: string }> = [
  { key: "capabilities", href: "/#capabilities", label: "Capabilities" },
  { key: "architecture", href: "/#architecture", label: "Architecture" },
  { key: "showcase", href: "/gallery", label: "Showcase" },
  { key: "docs", href: "/docs", label: "Docs" },
];

export function Navbar() {
  const pathname = usePathname();
  const { theme, toggleTheme } = useNovaTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeAnchor, setActiveAnchor] = useState<NavKey | null>(null);

  useEffect(() => {
    if (pathname !== "/") {
      return;
    }

    const updateFromScroll = () => {
      const archEl = document.getElementById("architecture");
      const capEl = document.getElementById("capabilities");
      const showEl = document.getElementById("showcase");
      const scrollY = window.scrollY;
      const offset = 180;

      if (archEl && scrollY + offset >= archEl.offsetTop) {
        setActiveAnchor("architecture");
      } else if (capEl && scrollY + offset >= capEl.offsetTop) {
        setActiveAnchor("capabilities");
      } else if (showEl && scrollY + offset >= showEl.offsetTop) {
        setActiveAnchor("showcase");
      } else {
        setActiveAnchor(null);
      }
    };

    updateFromScroll();
    window.addEventListener("scroll", updateFromScroll, { passive: true });
    window.addEventListener("hashchange", updateFromScroll);
    return () => {
      window.removeEventListener("scroll", updateFromScroll);
      window.removeEventListener("hashchange", updateFromScroll);
    };
  }, [pathname]);

  const isNavItemActive = (key: NavKey): boolean => {
    if (key === "docs") {
      return pathname === "/docs" || pathname.startsWith("/docs/");
    }
    if (key === "showcase") {
      return pathname === "/gallery" || (pathname === "/" && activeAnchor === "showcase");
    }
    if (pathname === "/") {
      return activeAnchor === key;
    }
    return false;
  };

  return (
    <header className="sticky top-0 z-50 px-3 pt-4 sm:px-6 lg:px-8">
      <nav
        aria-label="Primary navigation"
        className="nova-glass-panel mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 rounded-full px-3 sm:px-4"
      >
        {/* Left: N.O.V.A Mark */}
        <Link
          href="/"
          className="inline-flex items-center gap-2.5 rounded-full pl-1 pr-2 py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]"
          aria-label="N.O.V.A Home"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--nova-border)] bg-[var(--nova-glass)]">
            <NovaCompass3D size={24} />
          </span>
          <span className="text-sm font-semibold tracking-tight text-[var(--nova-text)]">
            N.O.V.A
          </span>
        </Link>

        {/* Center: Floating Translucent Pill Nav */}
        <div
          aria-label="Primary sections"
          className="hidden items-center gap-1 rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] p-1 backdrop-blur-md md:inline-flex"
        >
          {NAV_ITEMS.map((item) => {
            const active = isNavItemActive(item.key);
            return (
              <Link
                key={item.key}
                href={item.href}
                className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399] ${
                  active
                    ? "bg-[var(--nova-glass-hover)] text-[var(--nova-text)] shadow-sm"
                    : "text-[var(--nova-muted)] hover:bg-[var(--nova-glass)] hover:text-[var(--nova-text)]"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>

        {/* Right: Theme Toggle + Download CTA Pill */}
        <div className="hidden items-center gap-2 md:flex">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="nova-glass-pill nova-interactive-pill inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--nova-muted)] hover:text-[var(--nova-text)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <Link
            href="/download"
            className="nova-interactive-pill inline-flex items-center gap-2.5 rounded-full bg-[var(--nova-solid-bg)] py-1.5 pl-4 pr-1.5 text-xs font-semibold text-[var(--nova-solid-text)] shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#34D399]"
          >
            <span>Download</span>
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--nova-solid-icon-bg)] text-[var(--nova-solid-icon-text)]">
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </Link>
        </div>

        {/* Mobile Controls */}
        <div className="flex items-center gap-2 md:hidden">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="nova-glass-pill inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--nova-muted)]"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-menu"
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            className="nova-glass-pill inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--nova-text)]"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </nav>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          id="mobile-nav-menu"
          className="nova-glass-panel mx-auto mt-2 max-w-7xl rounded-3xl p-4 md:hidden"
        >
          <div className="flex flex-col gap-1.5">
            {NAV_ITEMS.map((item) => {
              const active = isNavItemActive(item.key);
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  onClick={() => setMobileOpen(false)}
                  className={`rounded-2xl px-4 py-2.5 text-sm font-medium transition-colors ${
                    active
                      ? "bg-[var(--nova-glass-hover)] text-[var(--nova-text)]"
                      : "text-[var(--nova-muted)] hover:bg-[var(--nova-glass)] hover:text-[var(--nova-text)]"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            <Link
              href="/privacy"
              onClick={() => setMobileOpen(false)}
              className={`rounded-2xl px-4 py-2.5 text-sm font-medium transition-colors ${
                pathname === "/privacy"
                  ? "bg-[var(--nova-glass-hover)] text-[var(--nova-text)]"
                  : "text-[var(--nova-muted)] hover:bg-[var(--nova-glass)] hover:text-[var(--nova-text)]"
              }`}
            >
              Privacy &amp; Security
            </Link>
            <Link
              href="/download"
              onClick={() => setMobileOpen(false)}
              className="mt-2 inline-flex items-center justify-between rounded-full bg-[var(--nova-solid-bg)] py-2 pl-5 pr-2 text-sm font-semibold text-[var(--nova-solid-text)]"
            >
              <span>Download N.O.V.A v2.0</span>
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--nova-solid-icon-bg)] text-[var(--nova-solid-icon-text)]">
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </span>
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
