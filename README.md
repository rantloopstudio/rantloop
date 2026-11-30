# RantLoop

Automated Roblox rant video production: script (Gemini) > voiceover (Fish Audio) > render (GitHub Actions + FFmpeg) > publish (YouTube, Instagram).

Status: **Phase 1 foundations only.** See `PROJECT_STATUS.md`.

## Layout

```
supabase/migrations/   SQL migrations (source of truth for the schema)
worker/                Cloudflare Worker API + cron (Wrangler)
web/                   React + Vite + Tailwind dashboard (Cloudflare Pages)
.env.example           Variable names and placeholders only
```

## 1. Supabase

1. In the Supabase dashboard, copy the project URL, publishable key (`sb_publishable_...`) and secret key (`sb_secret_...`).
2. Apply migrations, either with the CLI:
   ```bash
   npm i -g supabase
   supabase link --project-ref <your-project-ref>
   supabase db push
   ```
   or by running `supabase/migrations/0001_init.sql` in the SQL editor. Do not edit the schema by hand in the dashboard; add a new migration file instead.
3. Confirm RLS is enabled on every table (the migration does this).

## 2. Worker (Cloudflare)

Install and run locally:
```bash
cd worker && npm install
```
Local secrets go in `worker/.dev.vars` (git-ignored). Example:
```
SUPABASE_URL=...
SUPABASE_PUBLISHABLE_KEY=...
SUPABASE_SECRET_KEY=...
CREDENTIAL_ENCRYPTION_KEY=...
GITHUB_TOKEN=...
GITHUB_OWNER=...
GITHUB_REPO=rantloop
GITHUB_WORKFLOW=render.yml
GITHUB_BRANCH=main
```
Generate the encryption key once and keep it safe. If it is lost, stored provider credentials cannot be decrypted:
```bash
openssl rand -base64 32
```
Run: `npm run dev` (serves `GET /api/health`).

Deploy (you run this; it has not been run for you):
```bash
npx wrangler secret put SUPABASE_SECRET_KEY
npx wrangler secret put CREDENTIAL_ENCRYPTION_KEY
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put SUPABASE_PUBLISHABLE_KEY
npx wrangler secret put SUPABASE_URL
npx wrangler secret put GITHUB_OWNER
npx wrangler secret put GITHUB_REPO
npx wrangler secret put GITHUB_WORKFLOW
npx wrangler secret put GITHUB_BRANCH
npm run deploy
```

## 3. Dashboard (Cloudflare Pages)

```bash
cd web && npm install
cp .env.example .env.local   # then fill in the publishable values
npm run dev
```
Pages build settings: root `web`, build command `npm run build`, output `dist`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` as Pages build variables. Do not put any secret key in `web/`.

## 4. Manual steps still remaining (you)

- Create the `rantloop` GitHub repo and push this code (or enable a GitHub connector).
- Revoke any GitHub token that has been pasted into chat, and create a fresh one for the Worker.
- Create Cloudflare account resources (Worker, Pages project, R2 bucket).
- Set up the Fish Audio API key and voice ID through the app's Settings page once Phase 3 is built.
- Set up the Meta developer app and Instagram Business/Creator account (Phase 5).
- Choose the YouTube publishing method (Phase 5).
- Approve any paid service before it is added.

## Security notes

- Provider API keys are encrypted in the Worker with AES-GCM before they reach the database. The key is bound to the user and provider, so a ciphertext cannot be copied to another row.
- `provider_credentials` has no client-facing policies. Only the Worker, using the secret key, can read it.
- Publishing is disabled by default. Automation stays off until you turn it on in Settings.
