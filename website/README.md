# N.O.V.A — Official Product & Documentation Website

Production website, interactive architecture portal, Windows distribution center, and MDX documentation for **N.O.V.A — Neural Orchestration and Virtual Assistant (`v2.0`)**.

## Local Development

```powershell
npm install
npm run dev
```

Open `http://localhost:3000`.

## Environment Variables

Copy `.env.example` to `.env.local` (or set in Vercel Project Settings -> Environment Variables):

| Variable | Visibility | Purpose |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SITE_URL` | Public | Canonical site URL for Open Graph, `sitemap.xml`, and `robots.txt` (auto-detected on Vercel via `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL` if unset). |
| `NEXT_PUBLIC_GITHUB_OWNER` | Public | GitHub repository owner for live GitHub Releases lookup and repository links. |
| `NEXT_PUBLIC_GITHUB_REPO` | Public | GitHub repository name containing release installers (`NOVA-Setup.exe`, `NOVA-Portable.exe`). |
| `GITHUB_RELEASE_TOKEN` | Server-only | Recommended read-only GitHub token on Vercel to avoid shared IP rate limits on `api.github.com`. Never expose with `NEXT_PUBLIC_`. |
| `RELEASE_MANIFEST_URL` | Server-only | Optional custom JSON release manifest URL instead of GitHub Releases. |
| `NEXT_PUBLIC_SUPPORT_URL` | Public | Optional external support URL (omitted when blank). |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Public | Optional support email address (omitted when blank). |

## Deploying to Vercel & GitHub

1. Push this directory to your GitHub repository (`main` branch).
2. Import the repository in **Vercel** (`Framework Preset: Next.js`).
3. Configure `NEXT_PUBLIC_GITHUB_OWNER`, `NEXT_PUBLIC_GITHUB_REPO`, and (recommended) server-only `GITHUB_RELEASE_TOKEN` in Vercel Environment Variables.
4. Click **Deploy**. `vercel.json` automatically configures security headers and Next.js routing.

## Scripts

- `npm run dev` — Run local development server
- `npm run typecheck` — Run TypeScript type checking (`tsc --noEmit`)
- `npm run lint` — Run ESLint
- `npm run build` — Build production bundle
- `npm run start` — Serve production build
