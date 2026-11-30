-- Replace Cloudflare R2-specific column names with provider-neutral storage keys.
alter table public.footage_assets rename column r2_key to storage_key;
alter table public.music_assets rename column r2_key to storage_key;
alter table public.voiceovers rename column r2_key to storage_key;
alter table public.videos rename column r2_key to storage_key;

alter table public.videos drop constraint if exists videos_status_check;
alter table public.videos add constraint videos_status_check
  check (status in ('draft','queued','rendering','rendered','failed','expired'));
