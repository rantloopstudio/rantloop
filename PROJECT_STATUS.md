# RantLoop Project Status

Last updated: 2026-11-30

## Completed

- Connected repository: rantloopstudio/rantloop.
- Supabase project: RobloxRant (aqiowelglbjdowznszdf), region ap-southeast-1.
- Initial schema migration is applied; 12 tables exist with RLS enabled.
- Responsive React/Vite dashboard with Supabase email/password authentication.
- Database-backed views for scripts, videos, footage, music, render jobs and publishing history.
- Editable automation settings (daily target, five schedule slots, audio levels).
- Root-level Cloudflare Workers deployment configuration now combines the Worker API entry point with the Vite static asset output.
- Frontend defaults to same-origin /api/* calls, so it does not need a separate Worker URL.

## Cloudflare Workers deployment settings required

- Root directory: repository root (/ or blank).
- Build command: npm run build.
- Deploy command: npm run deploy.
- Build variables: VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.
- Runtime Worker variables/secrets: configure server-side Supabase and GitHub credentials in Worker Settings → Variables and Secrets.
- Confirm the deployment reports a Worker script as well as static assets. It must not be static-assets-only.

## Implemented in the current development pass

- Authenticated Worker endpoints for encrypted provider credentials and Gemini script generation.
- Fish Audio timestamped TTS integration, writing MP3 audio and word-alignment JSON to the optional MEDIA R2 binding.
- Render job creation and GitHub Actions workflow dispatch with a shared-secret callback.
- FFmpeg workflow for 9:16 gameplay video, narration, optional low-volume music, word-timed captions, and MP4 upload to R2.
- Dashboard provider credential inputs, asset upload/manage actions, video downloads, and script → voiceover/render flow.
- YouTube Shorts and Instagram Reels publishing endpoints with independent job records; Instagram container processing is polled by the cron trigger.
- Five-minute Asia/Kolkata scheduler for up to five daily script/voiceover/render jobs when automation is enabled.
- Worker TypeScript validation workflow.

## Still required before end-to-end use

- Create the private R2 bucket `rantloop-media`, add the Wrangler `MEDIA` binding, and configure scoped R2 S3 credentials in the Worker and GitHub Actions.
- Add the documented Worker runtime variables/secrets and GitHub Actions secrets.
- Upload at least one Roblox gameplay clip to R2 and create its `footage_assets` row. Dashboard asset upload is not connected yet; music is optional.
- Worker TypeScript check and web production build both pass in GitHub Actions.
- Cloudflare deployment and one real script → Fish Audio → FFmpeg test are still unverified.
- Add and verify the user's own YouTube OAuth refresh-token JSON and Instagram Page access-token JSON.
- Run a real end-to-end render and one manual publish to each platform; no live external API publish has been tested yet.
- The scheduler generates/renders; automatic publishing is intentionally not enabled.

## Important

- One rendered MP4 is intended to be reused for YouTube Shorts and Instagram Reels.
- Publishing and scheduled automation remain off until the backend is implemented, configured and explicitly enabled.
- Supabase secret key and provider credentials must never be added to the frontend.
- No deployment or end-to-end success is claimed until verified from Cloudflare build logs and runtime checks.