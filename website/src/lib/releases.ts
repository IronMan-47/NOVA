import { siteConfig } from "./config";

export type ReleaseChannelState =
  | "published"
  | "prerelease"
  | "unconfigured"
  | "no-releases"
  | "error";

export interface ReleaseAssetInfo {
  name: string;
  kind: "installer" | "portable" | "checksum" | "other";
  downloadUrl: string;
  sizeBytes: number | null;
  sha256: string | null;
}

export interface ReleaseEntry {
  version: string;
  tagName: string;
  title: string;
  isPrerelease: boolean;
  publishedAt: string | null;
  htmlUrl: string | null;
  notes: string | null;
  installerAsset: ReleaseAssetInfo | null;
  portableAsset: ReleaseAssetInfo | null;
  checksumAsset: ReleaseAssetInfo | null;
  otherAssets: ReleaseAssetInfo[];
}

export interface ReleasesPayload {
  state: ReleaseChannelState;
  source: "github" | "manifest" | "none";
  repositoryUrl: string | null;
  latestStable: ReleaseEntry | null;
  latestPrerelease: ReleaseEntry | null;
  allReleases: ReleaseEntry[];
  errorMessage: string | null;
  checkedAt: string;
}

interface GitHubAssetRaw {
  name?: string;
  browser_download_url?: string;
  size?: number;
  digest?: string | null;
}

interface GitHubReleaseRaw {
  tag_name?: string;
  name?: string | null;
  prerelease?: boolean;
  draft?: boolean;
  published_at?: string | null;
  html_url?: string;
  body?: string | null;
  assets?: GitHubAssetRaw[];
}

interface ManifestReleaseRaw {
  version?: string;
  tag?: string;
  name?: string;
  isPrerelease?: boolean;
  publishedAt?: string | null;
  htmlUrl?: string | null;
  notes?: string | null;
  assets?: Array<{
    name: string;
    downloadUrl: string;
    sizeBytes?: number | null;
    sha256?: string | null;
  }>;
}

function classifyAssetKind(name: string): ReleaseAssetInfo["kind"] {
  const lower = name.toLowerCase();
  if (
    lower === siteConfig.expectedArtifacts.installer.toLowerCase() ||
    lower === "n.o.v.a-setup.exe"
  ) {
    return "installer";
  }
  if (
    lower === siteConfig.expectedArtifacts.portable.toLowerCase() ||
    lower === "n.o.v.a-portable.exe"
  ) {
    return "portable";
  }
  if (lower.endsWith(".sha256") || lower.includes("checksum") || lower.includes("sha256")) {
    return "checksum";
  }
  return "other";
}

function extractSha256FromDigest(digest: string | null | undefined): string | null {
  if (!digest) return null;
  const match = digest.match(/^sha256:([a-f0-9]{64})$/i);
  return match ? match[1].toLowerCase() : null;
}

function extractSha256FromNotes(notes: string | null | undefined, assetName: string): string | null {
  if (!notes) return null;
  const escaped = assetName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`([a-f0-9]{64})\\s+\\*?${escaped}`, "i"),
    new RegExp(`${escaped}[^\\n]*?([a-f0-9]{64})`, "i"),
  ];
  for (const pattern of patterns) {
    const match = notes.match(pattern);
    if (match?.[1]) return match[1].toLowerCase();
  }
  return null;
}

async function fetchChecksumMap(checksumUrl: string): Promise<Record<string, string>> {
  try {
    const res = await fetch(checksumUrl, {
      next: { revalidate: 300 },
    });
    if (!res.ok) return {};
    const text = await res.text();
    const map: Record<string, string> = {};
    for (const line of text.split(/\r?\n/)) {
      const match = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
      if (match) {
        map[match[2].trim().toLowerCase()] = match[1].toLowerCase();
      }
    }
    return map;
  } catch {
    return {};
  }
}

async function normalizeGitHubRelease(raw: GitHubReleaseRaw): Promise<ReleaseEntry> {
  const tagName = raw.tag_name?.trim() || "untagged";
  const version = tagName.replace(/^v/i, "");
  const notes = raw.body?.trim() || null;
  const rawAssets = Array.isArray(raw.assets) ? raw.assets : [];

  const checksumCandidate = rawAssets.find((a) =>
    a.name ? classifyAssetKind(a.name) === "checksum" : false
  );
  const checksumMap =
    checksumCandidate?.browser_download_url
      ? await fetchChecksumMap(checksumCandidate.browser_download_url)
      : {};

  const assets: ReleaseAssetInfo[] = rawAssets
    .filter((a): a is Required<Pick<GitHubAssetRaw, "name" | "browser_download_url">> & GitHubAssetRaw =>
      Boolean(a.name && a.browser_download_url)
    )
    .map((asset) => {
      const kind = classifyAssetKind(asset.name);
      const sha256 =
        extractSha256FromDigest(asset.digest) ??
        checksumMap[asset.name.toLowerCase()] ??
        extractSha256FromNotes(notes, asset.name);

      return {
        name: asset.name,
        kind,
        downloadUrl: asset.browser_download_url,
        sizeBytes: typeof asset.size === "number" ? asset.size : null,
        sha256,
      };
    });

  return {
    version,
    tagName,
    title: raw.name?.trim() || tagName,
    isPrerelease: Boolean(raw.prerelease),
    publishedAt: raw.published_at ?? null,
    htmlUrl: raw.html_url ?? null,
    notes,
    installerAsset: assets.find((a) => a.kind === "installer") ?? null,
    portableAsset: assets.find((a) => a.kind === "portable") ?? null,
    checksumAsset: assets.find((a) => a.kind === "checksum") ?? null,
    otherAssets: assets.filter((a) => a.kind === "other"),
  };
}

function normalizeManifestRelease(raw: ManifestReleaseRaw): ReleaseEntry {
  const tagName = raw.tag?.trim() || raw.version?.trim() || "untagged";
  const version = raw.version?.trim() || tagName.replace(/^v/i, "");
  const assets: ReleaseAssetInfo[] = (raw.assets ?? [])
    .filter((a) => Boolean(a.name && a.downloadUrl))
    .map((a) => ({
      name: a.name,
      kind: classifyAssetKind(a.name),
      downloadUrl: a.downloadUrl,
      sizeBytes: typeof a.sizeBytes === "number" ? a.sizeBytes : null,
      sha256: a.sha256?.trim().toLowerCase() || null,
    }));

  return {
    version,
    tagName,
    title: raw.name?.trim() || tagName,
    isPrerelease: Boolean(raw.isPrerelease),
    publishedAt: raw.publishedAt ?? null,
    htmlUrl: raw.htmlUrl ?? null,
    notes: raw.notes?.trim() || null,
    installerAsset: assets.find((a) => a.kind === "installer") ?? null,
    portableAsset: assets.find((a) => a.kind === "portable") ?? null,
    checksumAsset: assets.find((a) => a.kind === "checksum") ?? null,
    otherAssets: assets.filter((a) => a.kind === "other"),
  };
}

export async function getReleasesPayload(): Promise<ReleasesPayload> {
  const checkedAt = new Date().toISOString();
  const manifestUrl = process.env.RELEASE_MANIFEST_URL?.trim();

  if (manifestUrl) {
    try {
      const res = await fetch(manifestUrl, {
        next: { revalidate: 300 },
      });
      if (!res.ok) {
        return {
          state: "error",
          source: "manifest",
          repositoryUrl: siteConfig.githubUrl,
          latestStable: null,
          latestPrerelease: null,
          allReleases: [],
          errorMessage: `Release manifest returned HTTP ${res.status}.`,
          checkedAt,
        };
      }
      const json = (await res.json()) as ManifestReleaseRaw | ManifestReleaseRaw[];
      const list = Array.isArray(json) ? json : [json];
      const entries = list.map(normalizeManifestRelease);
      const latestStable = entries.find((r) => !r.isPrerelease) ?? null;
      const latestPrerelease = entries.find((r) => r.isPrerelease) ?? null;

      return {
        state: latestStable ? "published" : latestPrerelease ? "prerelease" : "no-releases",
        source: "manifest",
        repositoryUrl: siteConfig.githubUrl,
        latestStable,
        latestPrerelease,
        allReleases: entries,
        errorMessage: null,
        checkedAt,
      };
    } catch (error) {
      return {
        state: "error",
        source: "manifest",
        repositoryUrl: siteConfig.githubUrl,
        latestStable: null,
        latestPrerelease: null,
        allReleases: [],
        errorMessage:
          error instanceof Error ? error.message : "Unable to load release manifest.",
        checkedAt,
      };
    }
  }

  if (siteConfig.githubOwner && siteConfig.githubRepo) {
    const apiUrl = `https://api.github.com/repos/${encodeURIComponent(
      siteConfig.githubOwner
    )}/${encodeURIComponent(siteConfig.githubRepo)}/releases?per_page=10`;

    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "nova-product-website",
    };

    const serverToken = process.env.GITHUB_RELEASE_TOKEN?.trim();
    if (serverToken) {
      headers.Authorization = `Bearer ${serverToken}`;
    }

    try {
      const res = await fetch(apiUrl, {
        headers,
        next: { revalidate: 300 },
      });

      if (!res.ok) {
        const isRateLimited =
          res.status === 403 || res.status === 429;
        return {
          state: "error",
          source: "github",
          repositoryUrl: siteConfig.githubUrl,
          latestStable: null,
          latestPrerelease: null,
          allReleases: [],
          errorMessage:
            res.status === 404
              ? "Configured GitHub repository or releases endpoint was not found (HTTP 404)."
              : isRateLimited
              ? "GitHub Releases live API rate limit reached for this host. Use the direct GitHub Releases button below to download installers."
              : `GitHub Releases API returned HTTP ${res.status}.`,
          checkedAt,
        };
      }

      const rawReleases = (await res.json()) as GitHubReleaseRaw[];
      const publicReleases = rawReleases.filter((r) => !r.draft);
      const entries = await Promise.all(publicReleases.map(normalizeGitHubRelease));
      const latestStable = entries.find((r) => !r.isPrerelease) ?? null;
      const latestPrerelease = entries.find((r) => r.isPrerelease) ?? null;

      return {
        state: latestStable ? "published" : latestPrerelease ? "prerelease" : "no-releases",
        source: "github",
        repositoryUrl: siteConfig.githubUrl,
        latestStable,
        latestPrerelease,
        allReleases: entries,
        errorMessage: null,
        checkedAt,
      };
    } catch (error) {
      return {
        state: "error",
        source: "github",
        repositoryUrl: siteConfig.githubUrl,
        latestStable: null,
        latestPrerelease: null,
        allReleases: [],
        errorMessage:
          error instanceof Error ? error.message : "Failed to reach GitHub Releases API.",
        checkedAt,
      };
    }
  }

  return {
    state: "unconfigured",
    source: "none",
    repositoryUrl: null,
    latestStable: null,
    latestPrerelease: null,
    allReleases: [],
    errorMessage: null,
    checkedAt,
  };
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) {
    return "Pending release metadata";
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

export function formatReleaseDate(iso: string | null): string {
  if (!iso) return "Not yet published";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "Not yet published";
  return parsed.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
