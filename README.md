# N.O.V.A — Neural Orchestration and Virtual Assistant

> **Local-first AI Desktop Software (desktop/) & Official Web Platform (website/)**

Built in **Bhopal, Madhya Pradesh, India** · Support & Inquiries: **iron10man20@gmail.com**

---

## Repository Layout

| Directory | Stack | Purpose |
| :--- | :--- | :--- |
| **desktop/** | Electron · React · TypeScript · Three.js · Python (aster-whisper, Piper) · Ollama | Windows desktop assistant with 5-layer bounded orchestration, 3D companion orb (
ova-orb.glb), floating widget, screen perception, voice I/O, and DPAPI-encrypted integrations. |
| **website/** | Next.js 16 · React 19 · Tailwind CSS v4 · MDX · Vercel | Public landing page, interactive pipeline/memory simulator, 5-layer architecture explorer, Windows download center, showcase gallery, and documentation. |

---

## Deploying the Website on Vercel

1. Import **IronMan-47/NOVA** in **Vercel**.
2. Set **Root Directory** to **website**.
3. Configure optional Environment Variables in Vercel:
   - NEXT_PUBLIC_GITHUB_OWNER=IronMan-47
   - NEXT_PUBLIC_GITHUB_REPO=NOVA
   - GITHUB_RELEASE_TOKEN *(optional server-only PAT for higher GitHub Releases API rate limits)*
4. Deploy — website/vercel.json handles headers and Next.js routing automatically.

---

## Local Quick Start

### 1. Product Website (website/)
```powershell
cd website
npm install
npm run dev
```

### 2. Desktop Software (desktop/)

**Prerequisites:** Windows 10/11 (x64), [Ollama for Windows](https://ollama.com/download/windows) (http://127.0.0.1:11434), Node.js 20+, Python 3.11.

```powershell
ollama pull qwen3.5:4b
# Optional vision model (dedicated GPU recommended):
ollama pull qwen3-vl:8b

cd desktop
npm install
python -m venv voice-worker\.venv
.\voice-worker\.venv\Scripts\pip.exe install -r voice-worker\requirements.txt
npm start
```

To run tests and package Windows installers (desktop/release/NOVA-Setup.exe & NOVA-Portable.exe):
```powershell
cd desktop
npm run typecheck
npm test
npm run package
```

> Upload NOVA-Setup.exe and NOVA-Portable.exe to **GitHub Releases** on IronMan-47/NOVA so the /download page on your Vercel site serves direct downloads automatically.
