-- RantLoop schema, migration 0001
-- Rules: every user-owned table has RLS. provider_credentials is server-only.

create extension if not exists pgcrypto;

-- Shared updated_at trigger
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- profiles (users)
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  insert into public.automation_settings (user_id) values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- automation_settings
create table public.automation_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  daily_target int not null default 5 check (daily_target between 0 and 5),
  schedule_times text[] not null default array['09:00','13:00','17:00','20:00','22:00'],
  voice_volume_db numeric not null default 0,
  music_volume_db numeric not null default -18,
  caption_style jsonb not null default '{"font":"Arial Black","size":64,"color":"#FFFFFF","position":"center-lower","highlight":"#FFD400"}'::jsonb,
  updated_at timestamptz not null default now()
);
create trigger automation_settings_updated before update on public.automation_settings
  for each row execute function public.set_updated_at();

-- scripts
create table public.scripts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  topic text not null,
  title text not null,
  hook text not null,
  narration text not null,
  closing_line text not null,
  caption_text text not null,
  content_hash text not null,
  status text not null default 'draft' check (status in ('draft','approved','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, content_hash)
);
create index scripts_user_topic_idx on public.scripts (user_id, lower(topic));
create index scripts_user_created_idx on public.scripts (user_id, created_at desc);
create trigger scripts_updated before update on public.scripts
  for each row execute function public.set_updated_at();

-- footage_assets
create table public.footage_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  storage_key text not null,
  original_name text,
  duration_ms int check (duration_ms > 0),
  width int check (width > 0),
  height int check (height > 0),
  enabled boolean not null default true,
  use_count int not null default 0,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, storage_key)
);
create index footage_assets_pick_idx on public.footage_assets (user_id, enabled, last_used_at nulls first);

-- music_assets
create table public.music_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  storage_key text not null,
  original_name text,
  duration_ms int check (duration_ms > 0),
  enabled boolean not null default true,
  use_count int not null default 0,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, storage_key)
);
create index music_assets_pick_idx on public.music_assets (user_id, enabled, last_used_at nulls first);

-- voiceovers
create table public.voiceovers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  script_id uuid not null references public.scripts(id) on delete cascade,
  provider text not null default 'fish_audio' check (provider in ('fish_audio')),
  provider_voice_id text,
  storage_key text,
  duration_ms int,
  character_count int,
  status text not null default 'pending' check (status in ('pending','running','succeeded','failed')),
  attempts int not null default 0,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index voiceovers_script_idx on public.voiceovers (script_id);
create trigger voiceovers_updated before update on public.voiceovers
  for each row execute function public.set_updated_at();

-- videos
create table public.videos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  script_id uuid not null references public.scripts(id) on delete cascade,
  voiceover_id uuid not null unique references public.voiceovers(id) on delete cascade,
  footage_asset_id uuid references public.footage_assets(id) on delete set null,
  music_asset_id uuid references public.music_assets(id) on delete set null,
  storage_key text,
  status text not null default 'draft' check (status in ('draft','queued','rendering','rendered','failed','expired')),
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index videos_user_created_idx on public.videos (user_id, created_at desc);
create trigger videos_updated before update on public.videos
  for each row execute function public.set_updated_at();

-- render_jobs
create table public.render_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id uuid not null references public.videos(id) on delete cascade,
  idempotency_key text not null unique,
  status text not null default 'queued' check (status in ('queued','dispatched','running','succeeded','failed','cancelled')),
  attempts int not null default 0,
  next_attempt_at timestamptz,
  github_run_id bigint,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Only one active render per video at a time
create unique index render_jobs_one_active_idx on public.render_jobs (video_id)
  where status in ('queued','dispatched','running');
create index render_jobs_due_idx on public.render_jobs (status, next_attempt_at);
create trigger render_jobs_updated before update on public.render_jobs
  for each row execute function public.set_updated_at();

-- publishing_jobs (one row per video per platform, so platforms succeed or fail independently)
create table public.publishing_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id uuid not null references public.videos(id) on delete cascade,
  platform text not null check (platform in ('instagram','youtube')),
  idempotency_key text not null unique,
  status text not null default 'queued' check (status in ('queued','running','succeeded','failed','cancelled')),
  attempts int not null default 0,
  next_attempt_at timestamptz,
  external_id text,
  external_url text,
  platform_response jsonb,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (video_id, platform)
);
create index publishing_jobs_due_idx on public.publishing_jobs (status, next_attempt_at);
create trigger publishing_jobs_updated before update on public.publishing_jobs
  for each row execute function public.set_updated_at();

-- provider_credentials (encrypted by the Worker; server-only)
create table public.provider_credentials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('gemini','fish_audio','fish_audio_voice','youtube','instagram')),
  ciphertext text not null,
  iv text not null,
  key_version int not null default 1,
  masked_hint text,
  status text not null default 'unverified' check (status in ('unverified','valid','invalid')),
  last_tested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);
create trigger provider_credentials_updated before update on public.provider_credentials
  for each row execute function public.set_updated_at();

-- usage_history
create table public.usage_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null,
  operation text not null,
  units numeric not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index usage_history_user_idx on public.usage_history (user_id, created_at desc);

-- scheduled_jobs (daily slots; unique slot prevents duplicate daily runs)
create table public.scheduled_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  run_date date not null,
  slot_index int not null check (slot_index between 0 and 4),
  scheduled_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','running','done','failed','skipped')),
  attempts int not null default 0,
  video_id uuid references public.videos(id) on delete set null,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, run_date, slot_index)
);
create trigger scheduled_jobs_updated before update on public.scheduled_jobs
  for each row execute function public.set_updated_at();

-- Row Level Security
alter table public.profiles enable row level security;
alter table public.automation_settings enable row level security;
alter table public.scripts enable row level security;
alter table public.footage_assets enable row level security;
alter table public.music_assets enable row level security;
alter table public.voiceovers enable row level security;
alter table public.videos enable row level security;
alter table public.render_jobs enable row level security;
alter table public.publishing_jobs enable row level security;
alter table public.provider_credentials enable row level security;
alter table public.usage_history enable row level security;
alter table public.scheduled_jobs enable row level security;

create policy "profiles_own" on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy "profiles_update_own" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "automation_settings_own" on public.automation_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "scripts_own" on public.scripts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "footage_assets_own" on public.footage_assets for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "music_assets_own" on public.music_assets for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "voiceovers_own" on public.voiceovers for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "videos_own" on public.videos for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "render_jobs_own" on public.render_jobs for select to authenticated
  using (user_id = (select auth.uid()));
create policy "publishing_jobs_own" on public.publishing_jobs for select to authenticated
  using (user_id = (select auth.uid()));
create policy "usage_history_own" on public.usage_history for select to authenticated
  using (user_id = (select auth.uid()));
create policy "scheduled_jobs_own" on public.scheduled_jobs for select to authenticated
  using (user_id = (select auth.uid()));

-- Jobs and credentials are written only by the Worker (secret key bypasses RLS).
-- provider_credentials: no policies at all, and no grants to client roles.
revoke all on public.provider_credentials from anon, authenticated;
revoke insert, update, delete on public.render_jobs from anon, authenticated;
revoke insert, update, delete on public.publishing_jobs from anon, authenticated;
revoke insert, update, delete on public.usage_history from anon, authenticated;
revoke insert, update, delete on public.scheduled_jobs from anon, authenticated;
