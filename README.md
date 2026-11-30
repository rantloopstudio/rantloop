# RantLoop

Cloud-based Roblox rant video production: Gemini scripts → Fish Audio voiceover → GitHub Actions + FFmpeg render → one MP4 published to YouTube Shorts and Instagram Reels.

## Current app
- React + Vite + TypeScript dashboard in `web/`
- Supabase Auth and live reads from the RantLoop database
- Editable automation schedule and audio mix settings
- Cloudflare Worker source in `worker/`
- Supabase schema migrations in `supabase/migrations/`

## Web setup
Cloudflare Pages build configuration:
- Root directory: `web`
- Build command: `npm run build`
- Output directory: `dist`

Environment variables (Pages → Settings → Variables and Secrets):
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `VITE_WORKER_URL` (after deploying the Worker)

The browser only uses the Supabase publishable key. Never expose `sb_secret_...`, provider API keys, GitHub tokens or the credential encryption key to the browser.

## Supabase
Project ref: `aqiowelglbjdowznszdf` (RobloxRant). Initial schema migration `init_rantloop_schema` is already applied. Every public table has RLS enabled. Credentials are stored encrypted by the Worker in a server-only table with no client policies.

## Render architecture
The Worker will dispatch GitHub Actions. GitHub Actions downloads source assets from private R2, runs FFmpeg, uploads one final MP4 to R2 and calls back to the Worker. The same final file is then used for both platforms. Video binaries do not belong in Git.

## Current limitation
The dashboard is connected to Supabase for authentication, database-backed lists and automation preferences. Generation, uploads, rendering and publishing remain intentionally unavailable until the corresponding Worker routes and external platform credentials are configured. No placeholder success is shown.

See [PROJECT_STATUS.md](./PROJECT_STATUS.md).
