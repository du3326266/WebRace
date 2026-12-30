# 3D Racing Championship

A browser-based, single-player 3D car racing game built with **Three.js**, **TypeScript**, and **Vite**. Race through five distinct environments against ten AI opponents — no login, no backend, just open and drive.

---

## Prerequisites

- **Node.js** 18 or later
- **npm** 9 or later

---

## Local Development

Install dependencies and start the dev server:

```bash
npm install
npm run dev
```

The app opens at **http://localhost:3000** with hot module replacement enabled.

---

## Build for Production

```bash
npm run build
```

Compiled output is written to the `dist/` directory as a fully static site.

---

## Local Production Preview

Serve the production build locally to verify it before deploying:

```bash
npm run preview
```

---

## Deploy to Render

This project includes a [render.yaml](render.yaml) Blueprint configured as a **Render Static Site**.

### Option A — Render Blueprint (recommended)

1. Push this project to a GitHub/GitLab repository (note: `.gitignore` excludes `node_modules/` and `dist/`).
2. In the [Render Dashboard](https://dashboard.render.com), click **New +** → **Blueprint**.
3. Connect your repository — Render automatically detects `render.yaml`.
4. Click **Apply** to build and deploy.

### Option B — Manual Static Site Setup

1. In the Render Dashboard, click **New +** → **Static Site**.
2. Connect your repository and configure:
   - **Build Command:** `npm ci --include=dev && npm run build`
   - **Publish Directory:** `dist`
   - **Environment Variable:** `NODE_VERSION` = `20`
3. Under **Redirects/Rewrites**, add a rewrite rule:
   - **Source:** `/*`
   - **Destination:** `/index.html`
   - **Action:** `Rewrite`
4. Click **Create Static Site**.

---

## Deploy to Vercel

### Option A — Vercel CLI

1. Install the Vercel CLI globally:
   ```bash
   npm i -g vercel
   ```
2. Run the following command from the project root:
   ```bash
   vercel
   ```
3. Follow the interactive prompts. When asked for configuration:
   - **Framework preset:** Vite
   - **Output directory:** `dist`

### Option B — Vercel GitHub Integration

1. Push the repository to GitHub.
2. Go to [vercel.com](https://vercel.com) and click **Add New Project**.
3. Import your GitHub repository.
4. Set the framework to **Vite**; the output directory will be detected as `dist` automatically.
5. Click **Deploy**.

Subsequent pushes to the default branch redeploy automatically.

---

## Project Structure

```
src/
├── core/         # GameManager, game-state machine, event bus
├── physics/      # VehicleController, force integration, surface friction
├── ai/           # AIManager, AIController, driving profiles, waypoint following
├── track/        # TrackManager, checkpoint validation, lap state, race ranking
├── rendering/    # RenderManager, EffectComposer, quality presets, LOD, shadows
├── audio/        # AudioManager, engine loop, SFX, ambient audio
├── ui/           # UIManager, MainMenu, RaceHUD, PauseMenu, ResultsScreen, LoadingScreen
├── particles/    # ParticleSystem, emitter configs (exhaust, smoke, rain, snow, sparks)
├── maps/         # MapDefinition data for all five environments
└── vehicles/     # VehicleDefinition data, GLTF loader helpers
```

---

## Controls

| Key | Action |
|-----|--------|
| **W** / **↑** | Accelerate |
| **S** / **↓** | Brake / Reverse |
| **A** / **←** | Steer left |
| **D** / **→** | Steer right |
| **Space** | Handbrake (drift assist) |
| **Shift** | Nitro boost |
| **C** | Cycle camera (chase → hood → cockpit) |
| **R** | Reset vehicle to nearest checkpoint |
| **ESC** | Pause / open pause menu |

---

## Audio & Visual Credits

All audio effects, engine/screech synthesizers, ambient soundscapes (including rain and thunder), and racing music are generated procedurally in real time using the **Web Audio API** — zero external copyrighted assets required.

All 3D vehicles, track geometry, instanced scenery (trees, rocks, mesas, skyscrapers, streetlights, guardrails), PBR normal/roughness/AO textures, particle atlas, and volumetric sky/cloud shaders are generated procedurally at runtime using **Three.js**.

| Component | Source | License |
|-----------|--------|---------|
| Engine, nitro, gear-shift, screech, crash, thunder & music | Procedural Web Audio API (`src/audio/AudioManager.ts`) | Project / CC0 |
| PBR Road, Terrain, Window & Finish Banner textures | Procedural CanvasTexture (`src/rendering/ProceduralTextures.ts`) | Project / CC0 |
| 3D Vehicle Models & 5 Map Environments | Procedural Three.js geometry (`src/vehicles/`, `src/maps/`) | Project / CC0 |

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Renderer | Three.js r165+ · WebGL2 |
| Language | TypeScript |
| Build tool | Vite |
| Physics | Custom arcade-simulation |
| Asset format | GLTF 2.0 / GLB |
| Post-processing | Three.js EffectComposer (bloom, SSR, tone mapping) |
