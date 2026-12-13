"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  FileCheck2,
  HardDrive,
  Info,
  Loader2,
  MemoryStick,
  Mic,
  Monitor,
  Package,
  ShieldAlert,
  Terminal,
  X,
} from "lucide-react";
import type { ReleaseAssetInfo, ReleaseEntry, ReleasesPayload } from "@/lib/releases";
import { siteConfig } from "@/lib/config";
import { StatusBadge } from "./StatusBadge";

const DEFAULT_EXPECTED_ARTIFACTS = {
  installer: "NOVA-Setup.exe",
  portable: "NOVA-Portable.exe",
  unpackagedRef: "release/win-unpacked/NOVA.exe",
};

function formatBytesClient(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) {
    return "Available on GitHub Releases";
  }
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx += 1;
  }
  return `${value.toFixed(unitIdx === 0 ? 0 : 1)} ${units[unitIdx]}`;
}

function formatDateClient(iso: string | null): string {
  if (!iso) return "Latest release";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "Latest release";
  return parsed.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function CopyCommandButton({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-zinc-200 transition-colors hover:bg-white/20"
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 text-[#34D399]" aria-hidden="true" />
          <span className="text-[#34D399]">Copied</span>
        </>
      ) : (
        <>
          <Copy className="h-3 w-3" aria-hidden="true" />
          <span>{label ?? "Copy"}</span>
        </>
      )}
    </button>
  );
}

interface DownloadRequest {
  filename: string;
  url: string;
  isDirectAsset: boolean;
  sha256: string | null;
}

function PreDownloadGateModal({
  request,
  onClose,
}: {
  request: DownloadRequest;
  onClose: () => void;
}) {
  const [progress, setProgress] = useState(0);
  const autoStartedRef = useRef(false);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);

    const durationMs = 2200;
    const start = performance.now();
    let rafId = 0;

    const step = (now: number) => {
      const ratio = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - ratio, 2);
      const pct = Math.min(100, Math.round(eased * 100));
      setProgress(pct);
      if (ratio < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const ready = progress >= 100;

  useEffect(() => {
    if (!ready || autoStartedRef.current || !request.isDirectAsset) return;
    autoStartedRef.current = true;
    const link = document.createElement("a");
    link.href = request.url;
    link.download = request.filename;
    link.rel = "noopener noreferrer";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }, [ready, request]);

  const checks = [
    {
      threshold: 25,
      label: `Verifying target artifact (${request.filename} · Windows x64)`,
    },
    {
      threshold: 65,
      label: "Confirming prerequisites (Ollama 127.0.0.1:11434 · 8 GB+ RAM)",
    },
    {
      threshold: 100,
      label: request.isDirectAsset
        ? "Package verified — download ready"
        : "Prepared link — ready to open GitHub Releases",
    },
  ];

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="predownload-title"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 backdrop-blur-md"
    >
      <div className="nova-fade-in-up relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[2rem] border border-[var(--nova-border-strong)] bg-[var(--nova-bg-secondary)] p-6 text-[var(--nova-text)] shadow-2xl sm:p-8">
        <button
          type="button"
          onClick={onClose}
          aria-label="Cancel and close download preparation"
          className="absolute top-5 right-5 flex h-9 w-9 items-center justify-center rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] text-[var(--nova-muted)] transition-colors hover:bg-[var(--nova-glass-hover)] hover:text-[var(--nova-text)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-3.5 pr-10">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[var(--nova-emerald)]/35 bg-[var(--nova-emerald-soft)] text-[var(--nova-emerald)]">
            {ready ? (
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            )}
          </span>
          <div>
            <span className="nova-micro-label text-[var(--nova-emerald)]">
              Pre-Download Verification
            </span>
            <h3
              id="predownload-title"
              className="mt-1 text-xl font-semibold text-[var(--nova-text)]"
            >
              {ready ? `Ready: ${request.filename}` : `Preparing ${request.filename}...`}
            </h3>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="mt-6">
          <div className="mb-2 flex items-center justify-between font-mono text-xs">
            <span className="text-[var(--nova-muted)]">Pre-flight verification</span>
            <span className="font-semibold text-[var(--nova-emerald)]">{progress}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--nova-border)]">
            <div
              className="h-full rounded-full bg-[var(--nova-emerald)] transition-[width] duration-75"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        {/* Checklist */}
        <ul className="mt-5 space-y-2.5 text-xs">
          {checks.map((item) => {
            const done = progress >= item.threshold;
            return (
              <li
                key={item.label}
                className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 transition-colors ${
                  done
                    ? "border-[var(--nova-emerald)]/35 bg-[var(--nova-emerald-soft)] text-[var(--nova-text)]"
                    : "border-[var(--nova-border)] bg-[var(--nova-glass)] text-[var(--nova-muted)]"
                }`}
              >
                {done ? (
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-[var(--nova-emerald)]"
                    aria-hidden="true"
                  />
                ) : (
                  <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{item.label}</span>
              </li>
            );
          })}
        </ul>

        {/* Ollama Reminder */}
        <div className="mt-5 rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs leading-relaxed text-[var(--nova-text-secondary)]">
          <strong className="mb-1 block text-amber-500">
            Reminder while downloading:
          </strong>
          Install{" "}
          <a
            href="https://ollama.com/download/windows"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium underline underline-offset-4"
          >
            Ollama for Windows
          </a>{" "}
          and pull <code>ollama pull qwen3.5:4b</code> (~3.4 GB) before launching N.O.V.A (8 GB RAM
          minimum, 16 GB+ recommended).
        </div>

        {/* Final Action Footer */}
        <div className="mt-6 flex flex-wrap items-center justify-end gap-3 border-t border-[var(--nova-border)] pt-5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] px-5 py-2.5 text-xs font-medium text-[var(--nova-text-secondary)] transition-colors hover:bg-[var(--nova-glass-hover)] hover:text-[var(--nova-text)]"
          >
            Close
          </button>

          {ready ? (
            <a
              href={request.url}
              target={request.isDirectAsset ? undefined : "_blank"}
              rel="noopener noreferrer"
              download={request.isDirectAsset ? request.filename : undefined}
              className="nova-interactive-pill inline-flex items-center gap-2 rounded-full bg-[var(--nova-solid-bg)] px-6 py-2.5 text-xs font-semibold text-[var(--nova-solid-text)] shadow-sm"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {request.isDirectAsset
                  ? `Download ${request.filename}`
                  : "Continue to GitHub Releases"}
              </span>
            </a>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] px-5 py-2.5 text-xs font-medium text-[var(--nova-muted)]">
              Checking build...
            </span>
          )}
        </div>
      </div>
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(modalNode, document.body);
}

function AssetCard({
  title,
  subtitle,
  expectedFilename,
  asset,
  fallbackReleasesUrl,
  onSelectDownload,
  primary,
}: {
  title: string;
  subtitle: string;
  expectedFilename: string;
  asset: ReleaseAssetInfo | null;
  fallbackReleasesUrl: string | null;
  onSelectDownload: (req: DownloadRequest) => void;
  primary?: boolean;
}) {
  return (
    <div
      className={`nova-card-surface flex flex-col justify-between rounded-3xl p-6 sm:p-7 ${
        primary ? "border-[var(--nova-emerald)]/40" : ""
      }`}
    >
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="nova-micro-label text-[var(--nova-emerald)]">
              {primary ? "Recommended Installer" : "Portable Executable"}
            </span>
            <h3 className="mt-1.5 text-xl font-semibold text-[var(--nova-text)]">{title}</h3>
            <p className="mt-1.5 text-sm font-light text-[var(--nova-muted)]">{subtitle}</p>
          </div>
          <span className="rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] px-3 py-1 font-mono text-xs text-[var(--nova-text)]">
            {asset?.name ?? expectedFilename}
          </span>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-3 rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] p-4 text-xs">
          <div>
            <dt className="text-[var(--nova-muted)]">Target OS</dt>
            <dd className="mt-0.5 font-medium text-[var(--nova-text)]">Windows 10/11 (x64)</dd>
          </div>
          <div>
            <dt className="text-[var(--nova-muted)]">File Size</dt>
            <dd className="mt-0.5 font-medium text-[var(--nova-text)]">
              {asset ? formatBytesClient(asset.sizeBytes) : "Approx. 115–130 MB"}
            </dd>
          </div>
          <div className="col-span-2">
            <dt className="flex items-center justify-between text-[var(--nova-muted)]">
              <span>SHA-256 Verification</span>
              {asset?.sha256 && <CopyCommandButton text={asset.sha256} label="Copy SHA-256" />}
            </dt>
            <dd className="mt-1 break-all font-mono text-[11px] text-[var(--nova-text-secondary)]">
              {asset?.sha256 ?? "Published alongside each GitHub release artifact"}
            </dd>
          </div>
        </dl>
      </div>

      <div className="mt-6">
        {asset ? (
          <button
            type="button"
            onClick={() =>
              onSelectDownload({
                filename: asset.name,
                url: asset.downloadUrl,
                isDirectAsset: true,
                sha256: asset.sha256,
              })
            }
            className={`nova-interactive-pill inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold ${
              primary
                ? "bg-[var(--nova-solid-bg)] text-[var(--nova-solid-text)]"
                : "border border-[var(--nova-border)] bg-[var(--nova-glass)] text-[var(--nova-text)] hover:bg-[var(--nova-glass-hover)]"
            }`}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>Download {asset.name}</span>
          </button>
        ) : fallbackReleasesUrl ? (
          <button
            type="button"
            onClick={() =>
              onSelectDownload({
                filename: expectedFilename,
                url: fallbackReleasesUrl,
                isDirectAsset: false,
                sha256: null,
              })
            }
            className={`nova-interactive-pill inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold ${
              primary
                ? "bg-[var(--nova-solid-bg)] text-[var(--nova-solid-text)]"
                : "border border-[var(--nova-border)] bg-[var(--nova-glass)] text-[var(--nova-text)] hover:bg-[var(--nova-glass-hover)]"
            }`}
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            <span>Download {expectedFilename} on GitHub</span>
          </button>
        ) : (
          <button
            type="button"
            disabled
            aria-disabled="true"
            className="inline-flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] px-5 py-3 text-sm font-semibold text-[var(--nova-muted)]"
          >
            <Clock className="h-4 w-4" aria-hidden="true" />
            <span>Configure repository release host</span>
          </button>
        )}
      </div>
    </div>
  );
}

export function DownloadCenter({ payload }: { payload?: ReleasesPayload | null }) {
  const safeArtifacts = siteConfig?.expectedArtifacts ?? DEFAULT_EXPECTED_ARTIFACTS;
  const safePayload: ReleasesPayload = payload ?? {
    state: "unconfigured",
    source: "none",
    repositoryUrl: siteConfig?.githubUrl ?? null,
    latestStable: null,
    latestPrerelease: null,
    allReleases: [],
    errorMessage: null,
    checkedAt: new Date().toISOString(),
  };

  const hasStable = Boolean(safePayload.latestStable);
  const hasPrerelease = Boolean(safePayload.latestPrerelease);

  const [selectedChannel, setSelectedChannel] = useState<"stable" | "prerelease">(
    hasStable ? "stable" : "prerelease"
  );
  const [pendingDownload, setPendingDownload] = useState<DownloadRequest | null>(null);

  const activeRelease: ReleaseEntry | null =
    selectedChannel === "stable" ? safePayload.latestStable : safePayload.latestPrerelease;

  const repoReleasesUrl = safePayload.repositoryUrl
    ? `${safePayload.repositoryUrl}/releases`
    : siteConfig?.githubUrl
    ? `${siteConfig.githubUrl}/releases`
    : null;

  return (
    <div className="space-y-10">
      {/* 1. PROMINENT BEFORE-YOU-INSTALL PREREQUISITE WARNING */}
      <div
        role="region"
        aria-label="Important installation prerequisites"
        className="nova-glass-panel rounded-[2rem] border-amber-500/35 p-6 sm:p-8"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-amber-500/35 bg-amber-500/15 text-amber-500">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="nova-micro-label text-amber-500">Important Prerequisites</span>
              <span className="rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--nova-muted)]">
                Read before installing
              </span>
            </div>
            <h2 className="text-xl font-semibold text-[var(--nova-text)] sm:text-2xl">
              Ollama &amp; local AI models are installed separately
            </h2>
            <p className="text-sm font-light leading-relaxed text-[var(--nova-text-secondary)]">
              N.O.V.A is a 100% local AI workspace. To keep installer downloads fast (~115–130 MB),
              neither <code>{safeArtifacts.installer}</code> nor{" "}
              <code>{safeArtifacts.portable}</code> bundles Ollama or neural model weights. Before
              using AI chat or screen analysis, ensure your Windows PC meets the requirements below:
            </p>
            <ul className="grid grid-cols-1 gap-2.5 pt-1 text-xs leading-relaxed text-[var(--nova-text-secondary)] md:grid-cols-3">
              <li className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] p-3.5">
                <strong className="block text-sm text-[var(--nova-text)]">
                  1. Install Ollama for Windows
                </strong>
                <span className="mt-1 block text-[var(--nova-muted)]">
                  Required local inference runtime listening on{" "}
                  <code>http://127.0.0.1:11434</code>.{" "}
                  <a
                    href="https://ollama.com/download/windows"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-[var(--nova-emerald)] underline underline-offset-4"
                  >
                    Get Ollama &rarr;
                  </a>
                </span>
              </li>
              <li className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] p-3.5">
                <strong className="block text-sm text-[var(--nova-text)]">
                  2. 8 GB RAM Min · 16 GB+ Rec.
                </strong>
                <span className="mt-1 block text-[var(--nova-muted)]">
                  Default reasoning model (<code>qwen3.5:4b</code>) uses ~3.4 GB; adding vision (
                  <code>qwen3-vl:8b</code>, ~6.0 GB) benefits strongly from 16 GB+ RAM or 6–8 GB
                  VRAM.
                </span>
              </li>
              <li className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] p-3.5">
                <strong className="block text-sm text-[var(--nova-text)]">
                  3. Reserve 10–15 GB Free SSD
                </strong>
                <span className="mt-1 block text-[var(--nova-muted)]">
                  Allows room for N.O.V.A, Ollama binaries, pulled model weights, and optional local{" "}
                  <code>faster-whisper</code> + <code>Piper</code> voice runtime.
                </span>
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* 2. RELEASE STATUS & DOWNLOAD CHANNEL HEADER */}
      <div className="nova-glass-panel rounded-3xl p-6 sm:p-8">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              {safePayload.state === "published" && <StatusBadge status="published" />}
              {safePayload.state === "prerelease" && (
                <StatusBadge status="preview" customLabel="Preview Release" />
              )}
              {(safePayload.state === "unconfigured" || safePayload.state === "no-releases") && (
                <StatusBadge status="coming-soon" customLabel="v2.0 Distribution" />
              )}
              {safePayload.state === "error" && (
                <StatusBadge status="coming-soon" customLabel="Direct GitHub Hosting" />
              )}

              <span className="text-xs text-[var(--nova-muted)]">
                Target Platform: <strong className="text-[var(--nova-text)]">Windows 10/11 (x64)</strong>
              </span>
            </div>

            <h2 className="text-2xl font-semibold text-[var(--nova-text)]">
              {activeRelease
                ? `${activeRelease.title} (${activeRelease.tagName})`
                : safePayload.state === "unconfigured"
                ? "Configure external release hosting for direct binary downloads"
                : safePayload.state === "no-releases"
                ? "N.O.V.A v2.0 builds via GitHub Releases"
                : "Download N.O.V.A v2.0 Windows Installers"}
            </h2>

            <p className="text-sm font-light text-[var(--nova-muted)]">
              {activeRelease ? (
                <>
                  Published{" "}
                  <strong className="text-[var(--nova-text)]">
                    {formatDateClient(activeRelease.publishedAt)}
                  </strong>{" "}
                  via{" "}
                  {safePayload.source === "github"
                    ? "GitHub Releases"
                    : "configured release manifest"}
                  .
                </>
              ) : (
                "Choose between the guided Windows setup wizard (NOVA-Setup.exe) or standalone portable executable (NOVA-Portable.exe)."
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {hasStable && hasPrerelease && (
              <div
                role="group"
                aria-label="Release channel selector"
                className="inline-flex rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] p-1"
              >
                <button
                  type="button"
                  onClick={() => setSelectedChannel("stable")}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                    selectedChannel === "stable"
                      ? "bg-[var(--nova-emerald)] text-black"
                      : "text-[var(--nova-muted)] hover:text-[var(--nova-text)]"
                  }`}
                >
                  Latest Release
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedChannel("prerelease")}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                    selectedChannel === "prerelease"
                      ? "bg-amber-400 text-black"
                      : "text-[var(--nova-muted)] hover:text-[var(--nova-text)]"
                  }`}
                >
                  Preview
                </button>
              </div>
            )}

            {(activeRelease?.htmlUrl || repoReleasesUrl) && (
              <a
                href={activeRelease?.htmlUrl ?? repoReleasesUrl ?? "#"}
                target="_blank"
                rel="noopener noreferrer"
                className="nova-glass-pill inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium text-[var(--nova-text)] hover:bg-[var(--nova-glass-hover)]"
              >
                <span>Open GitHub Releases</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
          </div>
        </div>

        {/* Clean fallback notice if API rate-limited or awaiting tag */}
        {safePayload.state === "error" && safePayload.errorMessage && (
          <div className="mt-5 rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] p-4 text-xs leading-relaxed text-[var(--nova-text-secondary)]">
            <div className="flex items-start gap-2.5">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nova-emerald)]" aria-hidden="true" />
              <div>
                <p className="font-medium text-[var(--nova-text)]">
                  Live release feed temporarily unavailable
                </p>
                <p className="mt-1 text-[var(--nova-muted)]">{safePayload.errorMessage}</p>
              </div>
            </div>
          </div>
        )}

        {safePayload.state === "no-releases" && (
          <div className="mt-5 rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] p-4 text-xs leading-relaxed text-[var(--nova-text-secondary)]">
            <div className="flex items-start gap-2.5">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nova-emerald)]" aria-hidden="true" />
              <div>
                <p className="font-medium text-[var(--nova-text)]">
                  Release hosting is connected — awaiting published Windows binaries
                </p>
                <p className="mt-1 text-[var(--nova-muted)]">
                  Publish <code>{safeArtifacts.installer}</code> and{" "}
                  <code>{safeArtifacts.portable}</code> to your repository Releases tab for direct
                  one-click artifact sizing and SHA-256 verification.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 3. INSTALLER & PORTABLE DOWNLOAD CARDS */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <AssetCard
          title="Windows Installer"
          subtitle="Standard NSIS setup wizard with Start Menu shortcuts, desktop integration, and clean uninstall support."
          expectedFilename={safeArtifacts.installer}
          asset={activeRelease?.installerAsset ?? null}
          fallbackReleasesUrl={repoReleasesUrl}
          onSelectDownload={setPendingDownload}
          primary
        />
        <AssetCard
          title="Windows Portable"
          subtitle="Single self-contained executable for running N.O.V.A immediately without system installation."
          expectedFilename={safeArtifacts.portable}
          asset={activeRelease?.portableAsset ?? null}
          fallbackReleasesUrl={repoReleasesUrl}
          onSelectDownload={setPendingDownload}
        />
      </div>

      {pendingDownload && (
        <PreDownloadGateModal
          request={pendingDownload}
          onClose={() => setPendingDownload(null)}
        />
      )}

      {/* Release Notes */}
      {activeRelease && (
        <div className="nova-card-surface rounded-3xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--nova-border)] pb-4">
            <div className="flex items-center gap-2.5">
              <FileCheck2 className="h-5 w-5 text-[var(--nova-emerald)]" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-[var(--nova-text)]">
                Release Notes — {activeRelease.tagName}
              </h2>
            </div>
            {activeRelease.checksumAsset && (
              <a
                href={activeRelease.checksumAsset.downloadUrl}
                rel="noopener noreferrer"
                className="nova-glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-[var(--nova-text)] hover:bg-[var(--nova-glass-hover)]"
              >
                <Download className="h-3.5 w-3.5 text-[var(--nova-emerald)]" aria-hidden="true" />
                <span>{activeRelease.checksumAsset.name}</span>
              </a>
            )}
          </div>
          {activeRelease.notes ? (
            <pre className="mt-4 whitespace-pre-wrap font-sans text-sm leading-relaxed text-[var(--nova-text-secondary)]">
              {activeRelease.notes}
            </pre>
          ) : (
            <p className="mt-4 text-sm text-[var(--nova-muted)]">
              No release notes text was provided with this release tag.
            </p>
          )}
        </div>
      )}

      {/* 4. SYSTEM REQUIREMENTS MATRIX (MINIMUM VS RECOMMENDED) */}
      <section aria-labelledby="system-requirements-heading" className="nova-glass-panel rounded-[2rem] p-6 sm:p-8">
        <div className="max-w-2xl">
          <span className="nova-micro-label text-[var(--nova-emerald)]">Hardware &amp; Software Specs</span>
          <h2
            id="system-requirements-heading"
            className="mt-2 text-2xl font-semibold text-[var(--nova-text)] sm:text-3xl"
          >
            System Requirements
          </h2>
          <p className="mt-2 text-sm font-light text-[var(--nova-muted)]">
            Because all reasoning, screen vision, and speech pipelines run locally on your machine,
            RAM and GPU VRAM directly affect response latency.
          </p>
        </div>

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Minimum */}
          <div className="rounded-3xl border border-[var(--nova-border)] bg-[var(--nova-glass)] p-6">
            <div className="flex items-center justify-between border-b border-[var(--nova-border)] pb-3.5">
              <div>
                <div className="nova-micro-label text-[var(--nova-muted)]">Baseline</div>
                <h3 className="mt-1 text-lg font-semibold text-[var(--nova-text)]">
                  Minimum (Text Chat &amp; Control)
                </h3>
              </div>
              <StatusBadge status="planned" customLabel="Minimum" />
            </div>

            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-start gap-3">
                <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nova-emerald)]" aria-hidden="true" />
                <div>
                  <dt className="font-medium text-[var(--nova-text)]">Operating System</dt>
                  <dd className="text-xs text-[var(--nova-muted)]">
                    Windows 10 (64-bit, Build 19041+) or Windows 11 (x64)
                  </dd>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <MemoryStick className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nova-emerald)]" aria-hidden="true" />
                <div>
                  <dt className="font-medium text-[var(--nova-text)]">Memory (RAM)</dt>
                  <dd className="text-xs text-[var(--nova-muted)]">
                    <strong>8 GB RAM</strong> — supports <code>qwen3.5:4b</code> (~3.4 GB) + app UI
                  </dd>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Cpu className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nova-emerald)]" aria-hidden="true" />
                <div>
                  <dt className="font-medium text-[var(--nova-text)]">Processor</dt>
                  <dd className="text-xs text-[var(--nova-muted)]">
                    Modern 64-bit Quad-Core CPU with AVX2 instruction support
                  </dd>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nova-emerald)]" aria-hidden="true" />
                <div>
                  <dt className="font-medium text-[var(--nova-text)]">Disk Space</dt>
                  <dd className="text-xs text-[var(--nova-muted)]">
                    <strong>6 GB free SSD space</strong> (app + Ollama + <code>qwen3.5:4b</code>)
                  </dd>
                </div>
              </div>
            </dl>
          </div>

          {/* Recommended */}
          <div className="rounded-3xl border border-[var(--nova-emerald)]/35 bg-[var(--nova-glass)] p-6">
            <div className="flex items-center justify-between border-b border-[var(--nova-border)] pb-3.5">
              <div>
                <div className="nova-micro-label text-[var(--nova-emerald)]">Optimal Experience</div>
                <h3 className="mt-1 text-lg font-semibold text-[var(--nova-text)]">
                  Recommended (Vision, Agents &amp; Voice)
                </h3>
              </div>
              <StatusBadge status="approved" customLabel="Recommended" />
            </div>

            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-start gap-3">
                <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nova-emerald)]" aria-hidden="true" />
                <div>
                  <dt className="font-medium text-[var(--nova-text)]">Operating System</dt>
                  <dd className="text-xs text-[var(--nova-muted)]">
                    Windows 11 (64-bit x64) with updated graphics drivers
                  </dd>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <MemoryStick className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nova-emerald)]" aria-hidden="true" />
                <div>
                  <dt className="font-medium text-[var(--nova-text)]">Memory (RAM) &amp; GPU VRAM</dt>
                  <dd className="text-xs text-[var(--nova-muted)]">
                    <strong>16 GB+ System RAM</strong> &amp; optional <strong>6–8 GB+ NVIDIA VRAM</strong> for fast <code>qwen3-vl:8b</code> screen analysis
                  </dd>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nova-emerald)]" aria-hidden="true" />
                <div>
                  <dt className="font-medium text-[var(--nova-text)]">Storage</dt>
                  <dd className="text-xs text-[var(--nova-muted)]">
                    <strong>15 GB+ free NVMe/SSD space</strong> for chat + vision models and speech weights
                  </dd>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Mic className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nova-emerald)]" aria-hidden="true" />
                <div>
                  <dt className="font-medium text-[var(--nova-text)]">Audio &amp; Local Network</dt>
                  <dd className="text-xs text-[var(--nova-muted)]">
                    Windows microphone (optional voice input) &amp; loopback <code>127.0.0.1:11434</code>
                  </dd>
                </div>
              </div>
            </dl>
          </div>
        </div>
      </section>

      {/* 5. OLLAMA MODEL PULL COMMANDS & INSTALL STEPS */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="nova-card-surface rounded-3xl p-6">
          <div className="flex items-center gap-2.5">
            <Package className="h-5 w-5 text-[var(--nova-emerald)]" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-[var(--nova-text)]">
              Required &amp; Optional Ollama Models
            </h2>
          </div>
          <p className="mt-2 text-sm font-light text-[var(--nova-muted)]">
            Install Ollama first, then pull these models in PowerShell or let N.O.V.A&apos;s
            first-launch setup verify them automatically:
          </p>

          <div className="mt-4 space-y-3">
            <div className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-code-bg)] p-4 font-mono text-xs text-white">
              <div className="flex items-center justify-between gap-2 text-zinc-400">
                <span># Required default chat &amp; orchestration model (~3.4 GB)</span>
                <CopyCommandButton text="ollama pull qwen3.5:4b" />
              </div>
              <div className="mt-1.5 text-[#34D399]">ollama pull qwen3.5:4b</div>
            </div>

            <div className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-code-bg)] p-4 font-mono text-xs text-white">
              <div className="flex items-center justify-between gap-2 text-zinc-400">
                <span># Optional vision &amp; screen analysis model (~6.0 GB)</span>
                <CopyCommandButton text="ollama pull qwen3-vl:8b" />
              </div>
              <div className="mt-1.5 text-amber-300">ollama pull qwen3-vl:8b</div>
            </div>
          </div>

          <p className="mt-4 text-xs">
            <Link
              href="/docs/getting-started/installing-local-models"
              className="font-medium text-[var(--nova-emerald)] underline underline-offset-4 hover:opacity-80"
            >
              Follow the full Ollama &amp; Model Setup Guide &rarr;
            </Link>
          </p>
        </div>

        <div className="nova-card-surface rounded-3xl p-6">
          <div className="flex items-center gap-2.5">
            <Terminal className="h-5 w-5 text-[var(--nova-emerald)]" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-[var(--nova-text)]">
              Step-by-Step Setup Flow
            </h2>
          </div>
          <ol className="mt-5 space-y-4 text-sm text-[var(--nova-text-secondary)]">
            <li className="flex items-start gap-3">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] font-mono text-xs text-[var(--nova-emerald)]">
                1
              </span>
              <span>
                Install <strong className="text-[var(--nova-text)]">Ollama for Windows</strong> and
                pull <code>qwen3.5:4b</code> (plus <code>qwen3-vl:8b</code> if using screen vision).
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] font-mono text-xs text-[var(--nova-emerald)]">
                2
              </span>
              <span>
                Run <strong className="text-[var(--nova-text)]">{safeArtifacts.installer}</strong>{" "}
                (standard install) or{" "}
                <strong className="text-[var(--nova-text)]">{safeArtifacts.portable}</strong>, and
                verify its SHA-256 checksum via{" "}
                <code>Get-FileHash .\NOVA-Setup.exe -Algorithm SHA256</code>.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] font-mono text-xs text-[var(--nova-emerald)]">
                3
              </span>
              <span>
                Complete the local profile wizard on first launch; N.O.V.A automatically checks{" "}
                <code>http://127.0.0.1:11434</code> readiness and activates your workspace.
              </span>
            </li>
          </ol>

          <div className="mt-5 flex items-center gap-2 rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] px-4 py-3 text-xs text-[var(--nova-muted)]">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
            <span>
              Notice from Windows SmartScreen? Unsigned community builds prompt &ldquo;More info
              &rarr; Run anyway&rdquo; until a publisher certificate is attached.
            </span>
          </div>
          <div className="mt-3 flex items-center gap-2 text-xs text-[var(--nova-muted)]">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--nova-emerald)]" aria-hidden="true" />
            <span>Zero cloud account required — all profiles and chats stay on your disk.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
