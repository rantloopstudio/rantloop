# RantLoop

Cloud-based Roblox rant/storytime video production. The app turns an idea into an original script, generates timestamped narration, renders a vertical MP4 over gameplay, and can publish that finished file to YouTube Shorts and Instagram Reels.

## Stack

- React + Vite + TypeScript dashboard
- Cloudflare Worker for authenticated API routes and scheduled tasks
- Supabase Auth + Postgres
- Cloudflare R2 for private footage, music, voiceovers and final MP4s
- Gemini Interactions API for scripts and scheduled topic ideas
- Fish Audio timestamped TTS
- GitHub Actions + FFmpeg for rendering
- YouTube Data API and Instagram Graph API for optional publishing

## Deploy

Cloudflare Workers Builds settings:

| Setting | Value |
|---|---|
| Repository | `rantloopstudio/rantloop` |
| Root directory | repository root |
| Production branch | `main` |
| Build command | `npm run build` |
| Deploy command | `npm run deploy` |

Build-time variables (not Worker runtime secrets):
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `VITE_WORKER_URL` is optional; same-origin `/api/*` is the default.

Worker runtime variables/secrets:
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SECRET_KEY` (secret; server-side only)
- `CREDENTIAL_ENCRYPTION_KEY` (secret; base64 of 32 random bytes)
- `GITHUB_TOKEN` (secret; repository Actions write permission)
- `GITHUB_OWNER=rantloopstudio`
- `GITHUB_REPO=rantloop`
- `GITHUB_WORKFLOW=render-video.yml`
- `GITHUB_BRANCH=main`
- `RENDER_CALLBACK_SECRET` (secret)
- R2 settings below once the bucket exists.

Never expose Supabase secret keys, provider keys, GitHub tokens or the encryption key to the browser.

## Supabase

Project ref: `aqiowelglbjdowznszdf` (`RobloxRant`). The schema migration is in `supabase/migrations/0001_init.sql`. User-owned tables have RLS; provider credentials have no client policies and are accessed only by the Worker.

## R2 setup (when you create the bucket)

The code is ready for a **private** R2 bucket named `rantloop-media`. The binding is intentionally not in `wrangler.jsonc` yet so deployments can continue before the bucket exists.

1. Create the private bucket `rantloop-media`.
2. Add this top-level property to `wrangler.jsonc`:
   ```json
   "r2_buckets": [
     { "binding": "MEDIA", "bucket_name": "rantloop-media" }
   ],
   ```
3. Create an R2 API token scoped to that bucket with object read/write permissions.
4. Add these Worker runtime variables/secrets:
   - `R2_ACCOUNT_ID`
   - `R2_BUCKET_NAME=rantloop-media`
   - `R2_ACCESS_KEY_ID` (secret)
   - `R2_SECRET_ACCESS_KEY` (secret)
   - `META_GRAPH_VERSION=v26.0` (optional override)
5. Add the same R2 account/bucket/access-key values as GitHub Actions secrets.
6. Redeploy the Worker so the `MEDIA` binding becomes active.

R2 browser uploads are proxied through the authenticated Worker and capped at 90 MB per file. R2 remains private. Instagram receives a one-hour presigned GET URL generated server-side with AWS SigV4; the app does not expose R2 credentials.

## GitHub Actions secrets

- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY`
- `R2_ACCOUNT_ID`
- `R2_BUCKET_NAME=rantloop-media`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `RENDER_CALLBACK_URL=https://rantloop.rantloopstudio.workers.dev/api/render/callback`
- `RENDER_CALLBACK_SECRET` (same value as Worker secret)

## Connect AI providers

Open **Settings → AI provider credentials** and save:
- Gemini API key
- Fish Audio API key
- Fish Audio voice/model ID

The Worker encrypts all credentials with AES-256-GCM before saving them to `provider_credentials`. Secret values are never returned to the browser.

Gemini uses `gemini-3.8-flash` through the Interactions API. Fish Audio uses the timestamped stream endpoint. Word-alignment snapshots are replaced per text chunk before a global caption timeline is assembled.

## Upload assets

Open **Footage Library** and upload MP4, WebM or MOV gameplay clips. Open **Music Library** and upload MP3, MP4/M4A, WAV, AAC or OGG audio. Files must be under 90 MB. Assets can be enabled, disabled or deleted. The renderer chooses the least-recently-used enabled gameplay clip and optional music track.

At least one enabled gameplay clip is required for a render. Music is optional.

## Generation and rendering

1. Generate a script in the dashboard.
2. Review the script and choose **Generate voiceover + render**.
3. Fish Audio generates MP3 narration and timestamp data; both are saved to R2.
4. The Worker creates a render job and dispatches `.github/workflows/render-video.yml`.
5. GitHub Actions downloads source assets from R2, runs FFmpeg and uploads a 1080×1920 MP4 to R2.
6. The Worker verifies the expected output key exists before marking the video rendered.
7. Download the MP4 from Video Library.

The renderer uses the workspace voice/music volume settings. Video binaries are not stored in GitHub.

## Scheduled production

The Worker cron runs every five minutes. When **Enable automatic production** is switched on in Settings, RantLoop checks the configured schedule in `Asia/Kolkata`, up to the daily target (maximum five). Each due slot is unique per user/date/index. The scheduler creates a fresh Roblox topic, generates a script and starts voiceover/rendering. A separate **Automatically publish scheduled videos** setting is off by default; when explicitly enabled, a successful scheduled render is sent to the connected YouTube and Instagram accounts. Manual publishing remains available for any rendered video.

## Social publishing

Publishing is available from the **Publish** action on a successfully rendered video. Each platform has its own job; one platform can succeed while the other fails.

Save these JSON values in **Settings → AI provider credentials**. They are encrypted by the Worker.

**YouTube** — create OAuth credentials with the `youtube.upload` scope and enable YouTube Data API v3 in the associated Google Cloud project:
```json
{
  "client_id": "YOUR_GOOGLE_OAUTH_CLIENT_ID",
  "client_secret": "YOUR_GOOGLE_OAUTH_CLIENT_SECRET",
  "refresh_token": "YOUR_GOOGLE_REFRESH_TOKEN",
  "privacy_status": "private",
  "made_for_kids": false
}
```
The default privacy is private. Set `privacy_status` to `public` only when you explicitly want uploads visible publicly. `made_for_kids` should reflect the actual intended audience.

**Instagram** — use a professional Creator/Business account connected to a Facebook Page, and a Page access token with the required content-publishing permission:
```json
{
  "ig_user_id": "YOUR_INSTAGRAM_PROFESSIONAL_ACCOUNT_ID",
  "page_access_token": "YOUR_PAGE_ACCESS_TOKEN"
}
```
The Worker creates a Reel container. The five-minute cron checks processing status and publishes it once Meta reports `FINISHED`. Instagram must be able to fetch the temporary presigned R2 video URL.

No login, identity, age, platform verification or permission checks are bypassed. The account owner must set up and authorize their own developer apps and credentials.

## Verification

GitHub Actions runs:
- Web production build + TypeScript check
- Worker TypeScript check
- Python render-script syntax check

These checks verify code/build integrity only. A real end-to-end render and live platform publishing still require the account owner's R2 bucket, provider keys, gameplay asset and social credentials.

## Current limitations

- R2 bucket/binding and scoped R2 API credentials must be added by the account owner.
- Real Gemini → Fish Audio → FFmpeg → R2 rendering has not yet been verified against the user's live keys and bucket.
- Live YouTube and Instagram publishing has not yet been tested against the user's own developer apps.
- The scheduler generates and renders; publishing is manual.
