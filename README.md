# RantLoop

Cloud-based internet-culture rant/storytime production. ChatGPT prepares original scripts and saves them to Supabase; RantLoop imports those drafts, generates timestamped narration, renders a vertical MP4 over gameplay, and can publish the finished file to YouTube Shorts and Instagram Reels.

## Stack

- React + Vite + TypeScript dashboard
- Cloudflare Worker for authenticated API routes and scheduled tasks
- Supabase Auth + Postgres
- Backblaze B2 private object storage (S3-compatible API)
- ChatGPT scheduled task for researched scripts, saved directly to the existing Supabase `scripts` table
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
- `B2_ENDPOINT` (e.g. `https://s3.us-west-004.backblazeb2.com`; use the endpoint shown in your bucket details)
- `B2_REGION` (e.g. `us-west-004`; use your bucket's actual region)
- `B2_BUCKET_NAME=rantloop-media`
- `B2_KEY_ID` (secret)
- `B2_APPLICATION_KEY` (secret)
- `META_GRAPH_VERSION=v26.0` (optional override)

Never expose Supabase secret keys, provider keys, GitHub tokens, Backblaze application keys or the encryption key to the browser.

## Supabase

Project ref: `aqiowelglbjdowznszdf` (`RobloxRant`). The schema migration is in `supabase/migrations/0001_init.sql`. User-owned tables have RLS; provider credentials have no client policies and are accessed only by the Worker.

The migration `20261130150017_switch_storage_to_backblaze_b2.sql` renames the old provider-specific file-key columns to `storage_key` and permits the `expired` video status. It has already been applied to the connected Supabase project.

## Backblaze B2 setup

1. Create a private bucket named `rantloop-media`.
2. Create a standard application key restricted to that bucket. It needs `listFiles`, `readFiles`, `writeFiles`, and `deleteFiles`; include `listAllBucketNames` if the console offers it for S3-compatible clients. Do not grant bucket-administration permissions.
3. Copy the bucket's S3 endpoint and region from its details.
4. Add the five B2 values above to Cloudflare Worker variables/secrets. The endpoint, region and bucket name are ordinary variables; the key ID and application key must be secrets.
5. Add the same five values as GitHub repository Actions secrets.
6. Redeploy the Worker. No Cloudflare R2 bucket binding or R2 API token is used.

The Worker proxies authenticated browser asset uploads to B2 and limits each upload to 40 MB to keep the upload request within Worker memory limits. The bucket stays private. Instagram receives a one-hour presigned GET URL generated server-side with AWS Signature V4.

## GitHub Actions secrets

- `SUPABASE_URL`
- `SUPABASE_SECRET_KEY`
- `B2_ENDPOINT`
- `B2_REGION`
- `B2_BUCKET_NAME=rantloop-media`
- `B2_KEY_ID`
- `B2_APPLICATION_KEY`
- `RENDER_CALLBACK_URL=https://rantloop.rantloopstudio.workers.dev/api/render/callback`
- `RENDER_CALLBACK_SECRET` (same value as the Worker secret)

## Connect production services

Open **Settings → Connected services** and save:
- Fish Audio API key
- Fish Audio voice/model ID
- Optional YouTube and Instagram publishing credentials

The Worker encrypts service credentials with AES-256-GCM before saving them to `provider_credentials`. Secret values are never returned to the browser. Fish Audio uses its timestamped stream endpoint; word-alignment snapshots are combined into a global caption timeline.

## Upload assets

Open **Footage Library** and upload MP4, WebM or MOV gameplay clips (up to 40 MB each). Open **Music Library** and upload MP3, MP4/M4A, WAV, AAC or OGG audio (up to 40 MB each). Assets can be enabled, disabled or deleted. The renderer chooses the least-recently-used enabled gameplay clip and optional music track.

At least one enabled gameplay clip is required for a render. Music is optional.

## Generation and rendering

1. The daily ChatGPT task researches current internet-culture topics and inserts up to three original drafts into `public.scripts` in Supabase.
2. RantLoop's **Script Inbox** reads those rows directly from Supabase for the signed-in user.
3. Review a draft and choose **Voiceover + render**.
4. Fish Audio generates MP3 narration and timestamp data; both are saved to B2.
5. The Worker creates a render job and dispatches `.github/workflows/render-video.yml`.
6. GitHub Actions downloads source assets from B2, runs FFmpeg and uploads a 1080×1920 MP4 to B2.
7. The Worker verifies the expected output key exists before marking the video rendered.
8. Download the MP4 from Video Library.

The renderer uses the workspace voice/music volume settings. Video binaries are not stored in GitHub.

## Storage retention

- Rendered MP4s are kept for 14 days, then automatically deleted and marked `expired` in the dashboard.
- Voiceover audio and caption files are also deleted after 14 days.
- Original gameplay and music assets remain until you manually delete them.
- The Supabase database retains script and publishing history after the MP4 expires.

## Scheduled script delivery

A ChatGPT scheduled task prepares three researched internet-culture scripts per run and inserts them as drafts into the existing Supabase `public.scripts` table. The Worker no longer researches or generates scripts and does not run automatic production. New drafts appear in **Script Inbox** after its next fetch or a manual sync. Voiceover, rendering and publishing are started manually from the app.

## Social publishing

For YouTube OAuth, register this exact authorized redirect URI in Google Auth Platform → Clients → your Web client:

`https://rantloop.rantloopstudio.workers.dev/api/youtube/callback`

In RantLoop, open Settings → Connected services, paste the full downloaded Google OAuth client JSON into the YouTube field, and choose **Connect YouTube**. Google redirects back to the Worker, which exchanges the authorization code and stores the refresh token encrypted. The OAuth client secret and refresh token must never be committed to the repository.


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
The Worker creates a Reel container. The five-minute cron checks processing status and publishes it once Meta reports `FINISHED`. Instagram must be able to fetch the temporary presigned B2 video URL.

No login, identity, age, platform verification or permission checks are bypassed. The account owner must set up and authorize their own developer apps and credentials.

## Verification

GitHub Actions runs:
- Web production build + TypeScript check
- Worker TypeScript check
- Python render-script syntax check
- Wrangler dry-run bundle

These checks verify code/build integrity only. A real end-to-end render and live platform publishing still require the account owner's B2 bucket, provider keys, gameplay asset and social credentials.

## Current limitations

- Backblaze B2 bucket and scoped application-key credentials must be added by the account owner.
- Real ChatGPT script import → Fish Audio → FFmpeg → Backblaze B2 rendering has not yet been verified end-to-end.
- Live YouTube and Instagram publishing has not yet been tested against the account owner's developer apps.
