"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, ChevronRight, Menu, X } from "lucide-react";
import type { DocNavGroup, DocSearchItem } from "@/lib/docs";
import { DocsSearch } from "./DocsSearch";

interface DocsSidebarProps {
  groups: DocNavGroup[];
  searchIndex: DocSearchItem[];
  onNavigate?: () => void;
}

function SidebarContent({ groups, searchIndex, onNavigate }: DocsSidebarProps) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const toggleGroup = (id: string) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-6">
      <DocsSearch items={searchIndex} />

      <div className="rounded-2xl border border-[var(--nova-border)] bg-[var(--nova-glass)] px-3.5 py-2.5 text-[11px] text-[var(--nova-muted)]">
        <span className="font-semibold text-[var(--nova-text)]">Platform:</span> Windows 10/11
        (v2.0)
      </div>

      <nav aria-label="Documentation sections" className="space-y-5">
        {groups.map((group) => {
          const isCollapsed = Boolean(collapsed[group.section.id]);
          return (
            <div key={group.section.id}>
              <button
                type="button"
                onClick={() => toggleGroup(group.section.id)}
                className="nova-micro-label flex w-full items-center justify-between py-1 text-left text-[var(--nova-text)] hover:opacity-80"
              >
                <span>{group.section.title}</span>
                {isCollapsed ? (
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--nova-muted)]" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--nova-muted)]" aria-hidden="true" />
                )}
              </button>

              {!isCollapsed && (
                <ul className="mt-2 space-y-0.5 border-l border-[var(--nova-border)] pl-3">
                  {group.items.map((item) => {
                    const href = `/docs/${item.slug}`;
                    const active = pathname === href;
                    return (
                      <li key={item.slug}>
                        <Link
                          href={href}
                          onClick={onNavigate}
                          className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[13px] transition-colors ${
                            active
                              ? "bg-[#34D399]/15 font-medium text-[#34D399]"
                              : "text-[var(--nova-muted)] hover:bg-[var(--nova-glass)] hover:text-[var(--nova-text)]"
                          }`}
                        >
                          <span className="truncate">{item.title}</span>
                          {item.status === "preview" && (
                            <span className="shrink-0 rounded-full bg-amber-400/15 px-2 py-0.5 text-[10px] font-medium text-amber-400">
                              Preview
                            </span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </nav>
    </div>
  );
}

export function DocsShell({
  groups,
  searchIndex,
  children,
}: {
  groups: DocNavGroup[];
  searchIndex: DocSearchItem[];
  children: React.ReactNode;
}) {
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      {/* Mobile Docs Toolbar */}
      <div className="flex items-center justify-between gap-3 border-b border-[var(--nova-border)] py-3 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          className="nova-glass-pill inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium text-[var(--nova-text)]"
        >
          <Menu className="h-4 w-4 text-[#34D399]" aria-hidden="true" />
          <span>Docs Navigation</span>
        </button>
        <div className="w-48 sm:w-64">
          <DocsSearch items={searchIndex} />
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <div className="relative z-10 flex h-full w-80 max-w-[85vw] flex-col overflow-y-auto border-r border-[var(--nova-border)] bg-[var(--nova-bg)] p-5">
            <div className="mb-4 flex items-center justify-between border-b border-[var(--nova-border)] pb-3">
              <span className="text-sm font-semibold text-[var(--nova-text)]">
                N.O.V.A Documentation
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close documentation menu"
                className="rounded-full p-1 text-[var(--nova-muted)] hover:bg-[var(--nova-glass)] hover:text-[var(--nova-text)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <SidebarContent
              groups={groups}
              searchIndex={searchIndex}
              onNavigate={() => setMobileDrawerOpen(false)}
            />
          </div>
        </div>
      )}

      <div className="flex gap-10 py-8 lg:py-12">
        <aside className="hidden w-72 shrink-0 lg:block">
          <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pr-2">
            <SidebarContent groups={groups} searchIndex={searchIndex} />
          </div>
        </aside>

        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
