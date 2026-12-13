"use client";

import React, { useState } from "react";
import { ArrowUpRight, Check, Copy, Mail, MapPin, MessageSquare } from "lucide-react";
import { siteConfig } from "@/lib/config";

const TOPICS = [
  "General Product Support",
  "Installation & Ollama Setup",
  "Enterprise & Team Deployment",
  "Security & Privacy Inquiry",
];

export function ContactSection() {
  const [selectedTopic, setSelectedTopic] = useState<string>(TOPICS[0]);
  const [messageDraft, setMessageDraft] = useState<string>("");
  const [copiedEmail, setCopiedEmail] = useState<boolean>(false);

  const email = siteConfig?.supportEmail || "iron10man20@gmail.com";
  const hq = siteConfig?.hqLocation || "Bhopal, Madhya Pradesh, India";

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(email);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const mailtoHref = `mailto:${email}?subject=${encodeURIComponent(
    `[N.O.V.A] ${selectedTopic}`
  )}${messageDraft.trim() ? `&body=${encodeURIComponent(messageDraft.trim())}` : ""}`;

  return (
    <section
      id="contact"
      aria-labelledby="contact-heading"
      className="mx-auto max-w-7xl px-4 pt-24 sm:px-6 sm:pt-28 lg:px-8"
    >
      <div className="nova-glass-panel rounded-[2.5rem] p-6 sm:p-10 lg:p-12">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
          {/* Left: Direct Engineering HQ & Contact Details */}
          <div className="space-y-6 lg:col-span-5">
            <div>
              <span className="nova-micro-label text-[var(--nova-emerald)]">
                Contact &amp; Engineering HQ
              </span>
              <h2
                id="contact-heading"
                className="mt-3 text-3xl font-semibold text-[var(--nova-text)] sm:text-4xl"
              >
                Built in Bhopal. Supported directly.
              </h2>
              <p className="mt-3 text-sm font-light leading-relaxed text-[var(--nova-muted)]">
                Reach the engineering team for installation troubleshooting, Windows deployment
                guidance, partnership inquiries, or security disclosures.
              </p>
            </div>

            <div className="space-y-3">
              {/* Email Address Card */}
              <div className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 text-xs text-[var(--nova-muted)]">
                    <Mail className="h-4 w-4 text-[var(--nova-emerald)]" aria-hidden="true" />
                    <span className="nova-micro-label">Direct Email</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyEmail}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--nova-border)] bg-[var(--nova-glass)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--nova-text-secondary)] transition-colors hover:bg-[var(--nova-glass-hover)]"
                  >
                    {copiedEmail ? (
                      <>
                        <Check className="h-3 w-3 text-[var(--nova-emerald)]" aria-hidden="true" />
                        <span className="text-[var(--nova-emerald)]">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        <span>Copy Email</span>
                      </>
                    )}
                  </button>
                </div>
                <a
                  href={`mailto:${email}`}
                  className="mt-2 block break-all font-mono text-sm font-medium text-[var(--nova-text)] transition-colors hover:text-[var(--nova-emerald)]"
                >
                  {email}
                </a>
              </div>

              {/* Headquarters Card */}
              <div className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] p-4">
                <div className="flex items-center gap-2.5 text-xs text-[var(--nova-muted)]">
                  <MapPin className="h-4 w-4 text-[var(--nova-emerald)]" aria-hidden="true" />
                  <span className="nova-micro-label">Engineering Headquarters</span>
                </div>
                <div className="mt-2 text-sm font-semibold text-[var(--nova-text)]">{hq}</div>
                <div className="mt-1 text-xs font-light text-[var(--nova-muted)]">
                  Support Hours · Mon–Sat, 10:00–19:00 IST (UTC+05:30)
                </div>
              </div>

              {siteConfig?.githubUrl && (
                <a
                  href={`${siteConfig.githubUrl}/issues`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] p-4 text-xs transition-colors hover:border-[var(--nova-border-strong)] hover:bg-[var(--nova-glass-hover)]"
                >
                  <div>
                    <div className="font-semibold text-[var(--nova-text)]">
                      Public Issue Tracker &amp; Release Support
                    </div>
                    <div className="mt-0.5 text-[var(--nova-muted)]">
                      Report reproducible desktop bugs directly on GitHub
                    </div>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--nova-emerald)]" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>

          {/* Right: Direct Mailto Inquiry Composer */}
          <div className="flex flex-col justify-between rounded-3xl border border-[var(--nova-border)] bg-[var(--nova-surface-card)] p-6 sm:p-8 lg:col-span-7">
            <div className="space-y-5">
              <div className="flex items-center gap-2.5">
                <MessageSquare className="h-5 w-5 text-[var(--nova-emerald)]" aria-hidden="true" />
                <h3 className="text-lg font-semibold text-[var(--nova-text)]">
                  Compose Direct Message
                </h3>
              </div>

              <div>
                <div className="nova-micro-label mb-2.5 text-[var(--nova-muted)]">
                  Select Topic
                </div>
                <div className="flex flex-wrap gap-2">
                  {TOPICS.map((topic) => (
                    <button
                      key={topic}
                      type="button"
                      onClick={() => setSelectedTopic(topic)}
                      className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-all duration-300 ${
                        selectedTopic === topic
                          ? "border-[var(--nova-emerald)]/50 bg-[var(--nova-emerald-soft)] text-[var(--nova-emerald)]"
                          : "border-[var(--nova-border)] bg-[var(--nova-glass)] text-[var(--nova-muted)] hover:text-[var(--nova-text)]"
                      }`}
                    >
                      {topic}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="nova-contact-note"
                  className="nova-micro-label mb-2 block text-[var(--nova-muted)]"
                >
                  Message Details (Opens your mail client)
                </label>
                <textarea
                  id="nova-contact-note"
                  rows={4}
                  value={messageDraft}
                  onChange={(e) => setMessageDraft(e.target.value)}
                  placeholder="Describe your Windows version, Ollama setup question, or deployment requirement..."
                  className="w-full rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] px-4 py-3 text-sm text-[var(--nova-text)] placeholder:text-[var(--nova-subtle)] focus:border-[var(--nova-emerald)] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--nova-border)] pt-5">
              <span className="text-xs text-[var(--nova-muted)]">
                Addressed to <code className="text-[var(--nova-text)]">{email}</code>
              </span>
              <a
                href={mailtoHref}
                className="nova-interactive-pill inline-flex items-center gap-2.5 rounded-full bg-[var(--nova-solid-bg)] py-2.5 pl-5 pr-2.5 text-xs font-semibold text-[var(--nova-solid-text)]"
              >
                <span>Open in Email Client</span>
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--nova-solid-icon-bg)] text-[var(--nova-solid-icon-text)]">
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
