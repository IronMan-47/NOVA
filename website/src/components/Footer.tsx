import React from "react";
import Link from "next/link";
import { ArrowUpRight, Mail, MapPin } from "lucide-react";
import { NovaLogo } from "./NovaLogo";
import { siteConfig } from "@/lib/config";

export function Footer() {
  const year = new Date().getFullYear();
  const supportEmail = siteConfig?.supportEmail || "iron10man20@gmail.com";
  const hqLocation = siteConfig?.hqLocation || "Bhopal, Madhya Pradesh, India";

  return (
    <footer className="border-t border-[var(--nova-border)] bg-[var(--nova-bg-secondary)]">
      <div className="mx-auto max-w-7xl px-4 pt-14 pb-8 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-4">
          <div className="space-y-4 md:col-span-1">
            <NovaLogo showSubtitle />
            <p className="text-sm font-light leading-relaxed text-[var(--nova-muted)]">
              Neural Orchestration and Virtual Assistant — a local-first AI desktop workspace for
              Windows running private Ollama reasoning, user-authorized perception, and isolated
              speech synthesis.
            </p>
            <div className="space-y-1.5 pt-1 text-xs text-[var(--nova-subtle)]">
              <div className="flex items-center gap-2">
                <MapPin className="h-3.5 w-3.5 text-[var(--nova-emerald)]" aria-hidden="true" />
                <span>HQ: {hqLocation}</span>
              </div>
              <div className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 text-[var(--nova-emerald)]" aria-hidden="true" />
                <a
                  href={`mailto:${supportEmail}`}
                  className="font-mono text-[var(--nova-muted)] transition-colors hover:text-[var(--nova-text)]"
                >
                  {supportEmail}
                </a>
              </div>
            </div>
          </div>

          <div>
            <h2 className="nova-micro-label text-[var(--nova-text)]">Product</h2>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <Link
                  href="/#pipeline"
                  className="text-[var(--nova-muted)] transition-colors hover:text-[var(--nova-text)]"
                >
                  Pipeline Simulator
                </Link>
              </li>
              <li>
                <Link
                  href="/#capabilities"
                  className="text-[var(--nova-muted)] transition-colors hover:text-[var(--nova-text)]"
                >
                  Capabilities
                </Link>
              </li>
              <li>
                <Link
                  href="/#architecture"
                  className="text-[var(--nova-muted)] transition-colors hover:text-[var(--nova-text)]"
                >
                  5-Layer Architecture
                </Link>
              </li>
              <li>
                <Link
                  href="/gallery"
                  className="text-[var(--nova-muted)] transition-colors hover:text-[var(--nova-text)]"
                >
                  Product Showcase
                </Link>
              </li>
              <li>
                <Link
                  href="/download"
                  className="text-[var(--nova-muted)] transition-colors hover:text-[var(--nova-text)]"
                >
                  Download for Windows
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h2 className="nova-micro-label text-[var(--nova-text)]">Documentation</h2>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <Link
                  href="/docs/getting-started/introduction-to-nova"
                  className="text-[var(--nova-muted)] transition-colors hover:text-[var(--nova-text)]"
                >
                  Getting Started
                </Link>
              </li>
              <li>
                <Link
                  href="/docs/getting-started/installing-local-models"
                  className="text-[var(--nova-muted)] transition-colors hover:text-[var(--nova-text)]"
                >
                  Ollama &amp; Model Setup
                </Link>
              </li>
              <li>
                <Link
                  href="/docs/developer-documentation/project-architecture"
                  className="text-[var(--nova-muted)] transition-colors hover:text-[var(--nova-text)]"
                >
                  System Architecture
                </Link>
              </li>
              <li>
                <Link
                  href="/docs/roadmap-and-releases/current-development-status"
                  className="text-[var(--nova-muted)] transition-colors hover:text-[var(--nova-text)]"
                >
                  Release Notes &amp; Compatibility
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h2 className="nova-micro-label text-[var(--nova-text)]">Trust &amp; Contact</h2>
            <ul className="mt-4 space-y-2.5 text-sm">
              <li>
                <Link
                  href="/privacy"
                  className="text-[var(--nova-muted)] transition-colors hover:text-[var(--nova-text)]"
                >
                  Privacy &amp; Security Guarantees
                </Link>
              </li>
              <li>
                <Link
                  href="/#contact"
                  className="text-[var(--nova-muted)] transition-colors hover:text-[var(--nova-text)]"
                >
                  Contact &amp; Support HQ
                </Link>
              </li>
              <li>
                <Link
                  href="/docs/privacy-and-security/known-limitations"
                  className="text-[var(--nova-muted)] transition-colors hover:text-[var(--nova-text)]"
                >
                  Operational Boundaries
                </Link>
              </li>
              {siteConfig.githubUrl && (
                <li>
                  <a
                    href={siteConfig.githubUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[var(--nova-muted)] transition-colors hover:text-[var(--nova-text)]"
                  >
                    <span>GitHub Repository</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </li>
              )}
              {siteConfig.supportUrl && (
                <li>
                  <a
                    href={siteConfig.supportUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[var(--nova-muted)] transition-colors hover:text-[var(--nova-text)]"
                  >
                    <span>External Support</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </li>
              )}
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-[var(--nova-border)] pt-6 text-xs text-[var(--nova-subtle)] sm:flex-row sm:items-center">
          <p>
            &copy; {year} N.O.V.A Desktop Software · {hqLocation}. All rights reserved.
          </p>
          <p>
            Local Ollama models (<code>qwen3.5:4b</code> and <code>qwen3-vl:8b</code>) are installed
            independently on your machine.
          </p>
        </div>

        {/* Oversized Editorial Bottom Wordmark */}
        <div
          aria-hidden="true"
          className="mt-8 select-none overflow-hidden border-t border-[var(--nova-border)] pt-4"
        >
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-[16vw] font-bold tracking-[-0.06em] leading-[0.85] text-[var(--nova-text)] opacity-[0.07] sm:text-[110px] lg:text-[156px]">
              n.o.v.a
            </span>
            <span className="hidden font-mono text-[11px] tracking-[0.2em] uppercase text-[var(--nova-subtle)] sm:inline-block">
              BHOPAL · MP · V2.0 LOCAL-FIRST
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}
