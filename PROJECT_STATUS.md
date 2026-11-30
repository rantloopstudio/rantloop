# RantLoop Project Status

Last updated: 2026-11-30

## Implemented

- React/Vite dashboard with Supabase email/password authentication.
- Supabase schema and RLS for workspace tables, plus the applied auto-publish opt-in setting migration.
- ChatGPT scheduled task writes researched script drafts to Supabase; dashboard imports them from `public.scripts`.
- Authenticated Worker APIs for encrypted production credentials, Fish Audio timestamped voiceovers, asset upload/manage, video download, rendering dispatch, callbacks and publishing.
- AES-256-GCM encryption for provider credentials; the credential table has no client policies.
- Backblaze B2 private object storage using the S3-compatible API and AWS Signature V4 signing.
- Cloudflare Worker cron handles Instagram processing checks and expired-media cleanup only; no AI script generation or automatic production.
- Optional auto-publishing for scheduled renders, disabled by default. Manual publish action is available for rendered videos.
- Independent YouTube Shorts and Instagram Reels jobs; Instagram container processing is polled by the cron.
- GitHub Actions render workflow: FFmpeg produces a 1080×1920 MP4 with gameplay, narration, optional music and timestamped captions, then uploads to Backblaze B2.
- Automatic 14-day cleanup for rendered MP4s and voiceover/caption files; source gameplay/music assets remain until manually deleted.
- Dashboard asset management, audio mix settings, script preview, video download and publishing history.

- The storage-key migration has been applied and the live schema was checked.

## Still required from the account owner

- Create the private Backblaze B2 bucket `rantloop-media`.
- Create a bucket-scoped application key with list/read/write/delete file permissions.
- Add `B2_ENDPOINT`, `B2_REGION`, `B2_BUCKET_NAME`, `B2_KEY_ID`, and `B2_APPLICATION_KEY` to Cloudflare Worker settings.
- Add the same B2 values as GitHub Actions repository secrets.
- Confirm existing Worker runtime variables/secrets are configured, including Supabase keys, credential encryption key, GitHub Actions token and callback secret.
- Add valid Fish Audio credentials in Settings; publishing credentials are optional.
- Upload at least one enabled Roblox gameplay clip (max 40 MB). Music is optional.
- Add YouTube OAuth refresh-token JSON and Instagram professional-account Page-token JSON if publishing is desired.


## Not yet verified

- Cloudflare production deployment after the Backblaze B2 changes.
- Real B2 upload/download, render callback and final MP4.
- Live YouTube or Instagram publishing against the account owner's credentials.

## Important

- No Cloudflare R2 binding or R2 API token is needed.
- Rendered videos and voiceover files expire after 14 days; raw gameplay/music assets are not automatically deleted.
- YouTube privacy defaults to private; set it to public explicitly in the saved YouTube JSON only when intended.
- Auto-publish is off by default and applies only to scheduled videos.
- ChatGPT is the only script authoring/research system; Gemini and Groq generation have been removed from the app and Worker.
- No external service success is claimed until an end-to-end run confirms it.
