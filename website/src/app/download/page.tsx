import type { Metadata } from "next";
import React from "react";
import Link from "next/link";
import { getReleasesPayload } from "@/lib/releases";
import { DownloadCenter } from "@/components/DownloadCenter";

export const metadata: Metadata = {
  title: "Download N.O.V.A v2.0 for Windows",
  description:
    "Download verified Windows builds of N.O.V.A v2.0 (NOVA-Setup.exe and NOVA-Portable.exe), inspect release metadata and SHA-256 checksums, and set up local Ollama models.",
};

export const revalidate = 300;

export default async function DownloadPage() {
  const payload = await getReleasesPayload();

  return (
    <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
      <div className="max-w-3xl">
        <span className="nova-micro-label text-[var(--nova-emerald)]">
          Windows Distribution · v2.0
        </span>
        <h1 className="mt-3 text-3xl font-semibold text-[var(--nova-text)] sm:text-5xl">
          Download N.O.V.A for Windows
        </h1>
        <p className="mt-4 text-base font-light leading-relaxed text-[var(--nova-muted)]">
          Official Windows builds are packaged with electron-builder as{" "}
          <code>NOVA-Setup.exe</code> and <code>NOVA-Portable.exe</code> with SHA-256 verification.
          Need setup guidance? Read the{" "}
          <Link
            href="/docs/getting-started/installation"
            className="text-[var(--nova-emerald)] underline underline-offset-4 hover:opacity-80"
          >
            Installation Documentation
          </Link>
          .
        </p>
      </div>

      <div className="mt-10">
        <DownloadCenter payload={payload} />
      </div>
    </div>
  );
}
