import type { Metadata } from "next";
import React from "react";
import Link from "next/link";
import { ArrowRight, Download, Images } from "lucide-react";
import { ProductGallery } from "@/components/ProductGallery";

export const metadata: Metadata = {
  title: "Product Showcase",
  description:
    "Live desktop captures of N.O.V.A v2.0 for Windows: standby and focus conversation modes, theme settings, floating 3D widget, personal context profile, and system diagnostics.",
};

export default function GalleryPage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
      <div className="flex flex-col justify-between gap-6 border-b border-[var(--nova-border)] pb-8 md:flex-row md:items-end">
        <div className="max-w-3xl">
          <div className="nova-glass-pill inline-flex items-center gap-2 rounded-full px-3.5 py-1.5">
            <Images className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
            <span className="nova-micro-label text-[var(--nova-text)]">Desktop Showcase</span>
          </div>
          <h1 className="mt-4 text-3xl font-semibold text-[var(--nova-text)] sm:text-5xl">
            N.O.V.A Product Showcase
          </h1>
          <p className="mt-4 text-base font-light leading-relaxed text-[var(--nova-muted)]">
            Captures of the running N.O.V.A v2.0 Windows application—showcasing standby and focus
            conversation modes, compact &amp; floating 3D widget layouts, visual themes, personal
            context calibration, and real-time Ollama, voice, and MCP diagnostics.
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-3">
          <Link
            href="/download"
            className="nova-interactive-pill inline-flex items-center gap-2 rounded-full bg-[var(--nova-solid-bg)] px-5 py-2.5 text-xs font-semibold text-[var(--nova-solid-text)]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download v2.0</span>
          </Link>
          <Link
            href="/docs"
            className="nova-glass-pill nova-interactive-pill inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-xs font-medium text-[var(--nova-text)]"
          >
            <span>Read Docs</span>
            <ArrowRight className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="mt-10">
        <ProductGallery />
      </div>
    </div>
  );
}
