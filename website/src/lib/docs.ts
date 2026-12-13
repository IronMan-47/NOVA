import fs from "fs";
import path from "path";
import matter from "gray-matter";
import type { StatusKind } from "@/components/StatusBadge";

export interface DocSectionMeta {
  id: string;
  title: string;
  description: string;
  order: number;
}

export const DOC_SECTIONS: DocSectionMeta[] = [
  {
    id: "getting-started",
    title: "Getting Started",
    description: "Introduction, Windows installation, Ollama setup, and first local conversation.",
    order: 1,
  },
  {
    id: "user-guide",
    title: "User Guide",
    description: "Using N.O.V.A's workspace, models, voice runtime, perception, and preview vision.",
    order: 2,
  },
  {
    id: "privacy-and-security",
    title: "Privacy and Security",
    description: "Local inference, in-memory screen capture, external services, and limitations.",
    order: 3,
  },
  {
    id: "troubleshooting",
    title: "Troubleshooting",
    description: "Diagnosing Ollama, model loading, memory, voice, screen capture, and install errors.",
    order: 4,
  },
  {
    id: "developer-documentation",
    title: "Developer Documentation",
    description: "Architecture, Electron IPC security, ModelManager, perception, and packaging.",
    order: 5,
  },
  {
    id: "roadmap-and-releases",
    title: "Release Notes & Compatibility",
    description: "N.O.V.A v2.0 release notes, platform compatibility, changelog, and operational boundaries.",
    order: 6,
  },
];

export type DocStatus = StatusKind | "stable";

export interface DocHeading {
  depth: 2 | 3;
  text: string;
  id: string;
}

export interface DocEntryMeta {
  slug: string; // e.g. "getting-started/introduction-to-nova"
  section: string;
  sectionTitle: string;
  title: string;
  description: string;
  order: number;
  status?: DocStatus;
  version?: string;
}

export interface DocEntry extends DocEntryMeta {
  content: string;
  headings: DocHeading[];
  plainExcerpt: string;
}

export interface DocSearchItem {
  slug: string;
  title: string;
  description: string;
  sectionTitle: string;
  status?: DocStatus;
  snippet: string;
}

export interface DocNavGroup {
  section: DocSectionMeta;
  items: DocEntryMeta[];
}

const DOCS_ROOT = path.join(process.cwd(), "src", "content", "docs");

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[`*_~()[\]{}<>.,!?:;"'/\\+=|@#$%^&]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function extractHeadings(markdown: string): DocHeading[] {
  const headings: DocHeading[] = [];
  const counts = new Map<string, number>();
  let inCodeBlock = false;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("```")) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;

    const match = line.match(/^(#{2,3})\s+(.+)$/);
    if (!match) continue;

    const depth = match[1].length as 2 | 3;
    const text = match[2].replace(/`/g, "").trim();
    const baseId = slugifyHeading(text);
    if (!baseId) continue;

    const seen = counts.get(baseId) ?? 0;
    counts.set(baseId, seen + 1);
    const id = seen === 0 ? baseId : `${baseId}-${seen}`;
    headings.push({ depth, text, id });
  }

  return headings;
}

function stripMarkdownForSearch(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[#>*_`~|-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function readDocFile(filePath: string, sectionId: string, filename: string): DocEntry {
  const raw = fs.readFileSync(filePath, "utf8");
  const { data, content } = matter(raw);
  const slugName = filename.replace(/\.mdx?$/i, "");
  const sectionMeta = DOC_SECTIONS.find((s) => s.id === sectionId);
  const slug = `${sectionId}/${slugName}`;

  return {
    slug,
    section: sectionId,
    sectionTitle: sectionMeta?.title ?? sectionId,
    title: typeof data.title === "string" ? data.title : slugName,
    description: typeof data.description === "string" ? data.description : "",
    order: typeof data.order === "number" ? data.order : 999,
    status: typeof data.status === "string" ? (data.status as DocStatus) : undefined,
    version: typeof data.version === "string" ? data.version : undefined,
    content,
    headings: extractHeadings(content),
    plainExcerpt: stripMarkdownForSearch(content).slice(0, 600),
  };
}

export function getAllDocs(): DocEntry[] {
  if (!fs.existsSync(DOCS_ROOT)) return [];

  const all: DocEntry[] = [];
  for (const section of DOC_SECTIONS) {
    const sectionDir = path.join(DOCS_ROOT, section.id);
    if (!fs.existsSync(sectionDir)) continue;

    const files = fs
      .readdirSync(sectionDir)
      .filter((name) => name.endsWith(".mdx") || name.endsWith(".md"));

    const sectionDocs = files
      .map((file) => readDocFile(path.join(sectionDir, file), section.id, file))
      .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));

    all.push(...sectionDocs);
  }

  return all;
}

export function getDocsNavigation(): DocNavGroup[] {
  const docs = getAllDocs();
  return DOC_SECTIONS.map((section) => ({
    section,
    items: docs
      .filter((d) => d.section === section.id)
      .map(({ content: _c, headings: _h, plainExcerpt: _p, ...meta }) => meta),
  })).filter((group) => group.items.length > 0);
}

export function getDocBySlug(slugParts: string[]): {
  doc: DocEntry;
  prev: DocEntryMeta | null;
  next: DocEntryMeta | null;
} | null {
  const targetSlug = slugParts.join("/");
  const docs = getAllDocs();
  const index = docs.findIndex((d) => d.slug === targetSlug);
  if (index === -1) return null;

  const doc = docs[index];
  const prevDoc = index > 0 ? docs[index - 1] : null;
  const nextDoc = index < docs.length - 1 ? docs[index + 1] : null;

  const toMeta = (entry: DocEntry | null): DocEntryMeta | null => {
    if (!entry) return null;
    const { content: _c, headings: _h, plainExcerpt: _p, ...meta } = entry;
    return meta;
  };

  return {
    doc,
    prev: toMeta(prevDoc),
    next: toMeta(nextDoc),
  };
}

export function getDocsSearchIndex(): DocSearchItem[] {
  return getAllDocs().map((d) => ({
    slug: d.slug,
    title: d.title,
    description: d.description,
    sectionTitle: d.sectionTitle,
    status: d.status,
    snippet: d.plainExcerpt,
  }));
}
