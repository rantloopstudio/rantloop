-- RantLoop: sound effects, meme images, and per-script edit timeline.
alter table public.scripts
  add column if not exists edit_timeline jsonb not null
  default '{"overlays":[],"sound_effects":[]}'::jsonb;

create table if not exists public.sfx_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  storage_key text not null,
  original_name text,
  content_type text not null,
  duration_ms integer check (duration_ms is null or duration_ms > 0),
  enabled boolean not null default true,
  use_count integer not null default 0,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, storage_key)
);
create index if not exists sfx_assets_pick_idx
  on public.sfx_assets (user_id, enabled, last_used_at nulls first);

create table if not exists public.meme_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  storage_key text not null,
  original_name text,
  content_type text not null,
  enabled boolean not null default true,
  use_count integer not null default 0,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, storage_key)
);
create index if not exists meme_assets_pick_idx
  on public.meme_assets (user_id, enabled, last_used_at nulls first);

alter table public.sfx_assets enable row level security;
alter table public.meme_assets enable row level security;

drop policy if exists "sfx_assets_select_own" on public.sfx_assets;
create policy "sfx_assets_select_own" on public.sfx_assets
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "meme_assets_select_own" on public.meme_assets;
create policy "meme_assets_select_own" on public.meme_assets
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.sfx_assets, public.meme_assets from anon, authenticated;
grant select on public.sfx_assets, public.meme_assets to authenticated;
grant select, insert, update, delete on public.sfx_assets, public.meme_assets to service_role;
