# RantLoop

Cloud-based Roblox rant video production: Gemini scripts → Fish Audio voiceover → GitHub Actions + FFmpeg render → one MP4 published to YouTube Shorts and Instagram Reels.

## Deployment target: Cloudflare Workers

This repository is configured as one full-stack Cloudflare Worker. It serves the React/Vite dashboard as static assets and runs the TypeScript API from the same deployment. Do not deploy this repository as a static-assets-only Worker.

Root-level deployment files:
- wrangler.jsonc — Worker entry point and static asset binding.
- package.json — root build and deploy scripts.
- worker/src/index.ts — server-side API entry point.
- web/ — React + Vite + TypeScript dashboard.

### Workers Builds settings

Connect rantloopstudio/rantloop to the Worker with:

| Setting | Value |
|---|---|
| Root directory | / (repository root; leave blank if blank means root) |
| Production branch | main |
| Build command | npm run build |
| Deploy command | npm run deploy |

Cloudflare Workers Builds runs the build command and then deploys with Wrangler. The root Wrangler config includes both main and assets, so the deployment contains a Worker script as well as the frontend. API routes under /api/* are sent to the Worker; other paths serve the SPA.

### Build-time variables

Set these under Worker → Settings → Build → Build variables and secrets. They are embedded in the frontend bundle at build time, so changing them requires a new build.
- VITE_SUPABASE_URL
- VITE_SUPABASE_PUBLISHABLE_KEY

The frontend uses same-origin /api/* requests by default. VITE_WORKER_URL is optional and normally should be left unset.

### Runtime Worker variables and secrets

Set server-side values under Worker → Settings → Variables and Secrets (not Build variables):
- SUPABASE_URL
- SUPABASE_PUBLISHABLE_KEY
- SUPABASE_SECRET_KEY (secret)
- CREDENTIAL_ENCRYPTION_KEY (secret)
- GITHUB_TOKEN (secret)
- GITHUB_OWNER = rantloopstudio
- GITHUB_REPO = rantloop
- GITHUB_WORKFLOW and GITHUB_BRANCH as required by the render workflow.

Never expose sb_secret_..., provider API keys, GitHub tokens or the credential encryption key to the browser. The Wrangler config uses keep_vars: true to preserve dashboard-managed runtime variables across deployments.

## Supabase

Project ref: aqiowelglbjdowznszdf (RobloxRant). Initial schema migration init_rantloop_schema is already applied. Every public table has RLS enabled. Credentials are intended to be stored encrypted by the Worker in a server-only table with no client policies.

## Render architecture

The Worker will dispatch GitHub Actions. GitHub Actions downloads source assets from private R2, runs FFmpeg, uploads one final MP4 to R2 and calls back to the Worker. The same final file is then used for both platforms. Video binaries do not belong in Git.

## Current implementation status

The dashboard includes Supabase authentication and database-backed lists/settings. The Worker currently exposes a health-check endpoint only. Gemini generation, Fish Audio voiceovers, R2 uploads, FFmpeg rendering, scheduled jobs and YouTube/Instagram publishing still need implementation and end-to-end tests. No placeholder success is shown.

See PROJECT_STATUS.md.

## Generation and rendering setup (new)

The Worker now provides authenticated endpoints for encrypted provider credentials, Gemini script generation, Fish Audio timestamped voice generation, and render-job dispatch. The render workflow is `.github/workflows/render-video.yml`; it runs FFmpeg in GitHub Actions and writes the final MP4 to R2. Instagram and YouTube publishing are not implemented or enabled.

### Required Worker configuration

Set these as Worker runtime variables/secrets (never as Vite build variables):

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY` (secret key; server-side only)
- `CREDENTIAL_ENCRYPTION_KEY` (secret; base64-encoded 32 random bytes)
- `GITHUB_TOKEN` (secret with Actions: write for this repository)
- `GITHUB_OWNER=rantloopstudio`
- `GITHUB_REPO=rantloop`
- `GITHUB_WORKFLOW=render-video.yml`
- `GITHUB_BRANCH=main`
- `RENDER_CALLBACK_SECRET` (secret shared with the render workflow)

Create a private Cloudflare R2 bucket named `rantloop-media` and add a Worker R2 binding named `MEDIA` pointing to it. Add the same bucket's R2 S3 credentials to GitHub Actions secrets. The Worker code currently checks for this binding at runtime; voiceover generation will return a clear setup error until it is attached.

### Required GitHub Actions secrets

- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY`
- `R2_ACCOUNT_ID`
- `R2_BUCKET_NAME=rantloop-media`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `RENDER_CALLBACK_URL=https://rantloop.rantloopstudio.workers.dev/api/render/callback`
- `RENDER_CALLBACK_SECRET` (same value as the Worker secret)

The dashboard Settings page accepts the Gemini API key, Fish Audio API key, and Fish Audio voice/model ID. The Worker encrypts each value with AES-256-GCM before storing it in `provider_credentials`. The Fish Audio timestamp stream supplies the word timing data used for captions.

### Asset requirement

The render workflow requires at least one enabled footage asset in `footage_assets` and its matching source object in R2. Music is optional. The dashboard's asset-upload flow is not connected yet, so don't expect the Upload buttons to work yet; asset upload is the next integration step.
