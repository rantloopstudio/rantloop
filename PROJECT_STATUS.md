# RantLoop Project Status

Last updated: 2026-11-30

## Implemented

- React/Vite dashboard with Supabase email/password authentication.
- Supabase schema and RLS for 12 workspace tables, plus an applied `auto_publish` opt-in setting migration.
- Authenticated Worker APIs for Gemini structured script generation, encrypted provider credentials, Fish Audio timestamped voiceovers, asset upload/manage, video download, rendering dispatch, callbacks and publishing.
- AES-256-GCM encryption for provider credentials; the credential table has no client policies.
- Cloudflare Worker cron every five minutes, using Asia/Kolkata schedule times, to create up to five scheduled script/voiceover/render jobs per day when enabled.
- Optional auto-publishing for scheduled renders, disabled by default. Manual publish action is available for rendered videos.
- Independent YouTube Shorts and Instagram Reels jobs; Instagram container processing is polled by the cron.
- GitHub Actions render workflow: FFmpeg produces a 1080×1920 MP4 with gameplay, narration, optional music and timestamped captions, then uploads to R2.
- Dashboard asset management, audio mix settings, script preview, video download and publishing history.
- GitHub Actions checks for web build, Worker TypeScript, Python syntax, and Wrangler bundling.

## Still required from the account owner

- Create the private R2 bucket `rantloop-media`.
- Add the `MEDIA` R2 binding in `wrangler.jsonc` after the bucket exists, then deploy.
- Add the R2 S3 API credentials as Worker runtime secrets and GitHub Actions secrets.
- Confirm the existing Worker runtime variables/secrets are configured, including the Supabase secret key, encryption key, GitHub Actions token and callback secret.
- Add valid Gemini and Fish Audio credentials in Settings.
- Upload at least one enabled Roblox gameplay clip. Music is optional.
- Add YouTube OAuth refresh-token JSON and Instagram professional-account Page-token JSON if publishing is desired.
- Run a real Gemini → Fish Audio → FFmpeg → R2 test and a live publish test on each connected platform.

## Not yet verified

- Cloudflare production deployment after the latest code changes.
- Real R2 upload/download, render callback and final MP4.
- Live YouTube or Instagram publishing against the account owner's credentials.

## Important

- R2 binding is intentionally omitted from Wrangler until the bucket exists, to avoid breaking deployments before setup.
- YouTube privacy defaults to private; set it to public explicitly in the saved YouTube JSON only when intended.
- Auto-publish is off by default and applies only to scheduled videos.
- No external service success is claimed until an end-to-end run confirms it.
