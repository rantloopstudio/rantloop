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


## Current end-to-end features

- Gemini script generation with structured JSON and duplicate detection.
- Fish Audio timestamped narration; alignment snapshots are combined into a word-timing track.
- R2 asset upload from the dashboard (MP4/WebM/MOV footage; MP3/MP4/WAV/AAC/OGG music), per-file enable/disable/delete, and private final-video downloads. Each browser upload is capped at 90 MB.
- GitHub Actions + FFmpeg rendering: 1080×1920, gameplay background, narration, optional low-volume music, karaoke-style captions, MP4 output in R2.
- Manual publishing from each rendered video to YouTube Shorts and Instagram Reels. Each platform has its own publishing job and failure state.
- A five-minute Worker cron checks the Asia/Kolkata schedule and can create up to five scripts/voiceovers/renders per day when automation is enabled. Publishing is deliberately a separate manual action.
- Dashboard build and Worker type checks run in GitHub Actions.

## Finish Cloudflare R2 setup when the bucket is created

The code is prepared for a private bucket named `rantloop-media`. The R2 binding is intentionally not declared in Wrangler until that bucket exists, so a deployment does not fail while the bucket is absent.

1. Create a **private** R2 bucket named `rantloop-media`.
2. In `wrangler.jsonc`, add this top-level property:
   ```json
   "r2_buckets": [
     { "binding": "MEDIA", "bucket_name": "rantloop-media" }
   ],
   ```
3. Create an R2 API token scoped only to this bucket, with object read/write permissions. Use its Access Key ID and Secret Access Key in the Worker and GitHub Actions secrets below.
4. Set the Worker runtime variables/secrets:
   - `R2_ACCOUNT_ID`
   - `R2_BUCKET_NAME=rantloop-media`
   - `R2_ACCESS_KEY_ID` (secret)
   - `R2_SECRET_ACCESS_KEY` (secret)
   - `META_GRAPH_VERSION=v26.0` (optional override)
5. Deploy the Worker. The `MEDIA` binding is used for private object writes/reads; the S3 credentials are used only to sign a one-hour private download URL for Instagram's server-side fetch.

## Worker runtime variables and secrets

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY` (secret; server-side only)
- `CREDENTIAL_ENCRYPTION_KEY` (secret; base64-encoded 32 random bytes)
- `GITHUB_TOKEN` (secret; repository Actions write permission)
- `GITHUB_OWNER=rantloopstudio`
- `GITHUB_REPO=rantloop`
- `GITHUB_WORKFLOW=render-video.yml`
- `GITHUB_BRANCH=main`
- `RENDER_CALLBACK_SECRET` (secret)
- The four R2 settings above once the bucket exists.

## GitHub Actions secrets

- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY`
- `R2_ACCOUNT_ID`
- `R2_BUCKET_NAME=rantloop-media`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `RENDER_CALLBACK_URL=https://rantloop.rantloopstudio.workers.dev/api/render/callback`
- `RENDER_CALLBACK_SECRET` (same value as Worker secret)

## Social publishing connections

Save these JSON objects in **Settings → AI provider credentials**. The Worker encrypts them before storing them. The actual token values are never sent back to the dashboard.

**YouTube** (OAuth refresh-token credentials with the `youtube.upload` scope):
```json
{
  "client_id": "YOUR_GOOGLE_OAUTH_CLIENT_ID",
  "client_secret": "YOUR_GOOGLE_OAUTH_CLIENT_SECRET",
  "refresh_token": "YOUR_GOOGLE_REFRESH_TOKEN",
  "privacy_status": "private",
  "made_for_kids": false
}
```
Change `privacy_status` to `public` only when you're ready for the channel to publish publicly. Google Cloud must have YouTube Data API v3 enabled and the OAuth consent/client configured.

**Instagram** (professional Creator/Business account connected to a Facebook Page; the token needs Instagram content-publishing permissions):
```json
{
  "ig_user_id": "YOUR_INSTAGRAM_PROFESSIONAL_ACCOUNT_ID",
  "page_access_token": "YOUR_PAGE_ACCESS_TOKEN"
}
```
The Instagram workflow creates a Reel container, checks processing status on the five-minute Worker cron, then publishes it when Meta reports `FINISHED`. Meta requires the video URL to be fetchable; RantLoop creates a one-hour presigned URL for the private R2 object.

Publishing is manual from a rendered video's **Publish** button. YouTube and Instagram are handled independently: one can succeed even if the other fails. A repeated publish request will not republish a platform job already marked successful.

## Build-time web variables

These remain separate from Worker runtime secrets:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `VITE_WORKER_URL` is optional when the frontend and Worker share the same origin.

## Current limitations

- Cloudflare R2 bucket/binding and R2 API credentials still need to be created/configured by the account owner.
- A real Gemini → Fish Audio → FFmpeg → R2 test requires valid provider keys, at least one gameplay clip, and the R2 setup above.
- YouTube and Instagram require the account owner's own valid developer app and publishing credentials. No login, identity, or platform verification is bypassed.
- The scheduler generates and renders only; posting is a separate manual action.
