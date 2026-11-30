-- Add covering indexes for frequently joined foreign-key columns.
create index if not exists publishing_jobs_user_id_idx on public.publishing_jobs (user_id);
create index if not exists render_jobs_user_id_idx on public.render_jobs (user_id);
create index if not exists scheduled_jobs_video_id_idx on public.scheduled_jobs (video_id);
create index if not exists videos_footage_asset_id_idx on public.videos (footage_asset_id);
create index if not exists videos_music_asset_id_idx on public.videos (music_asset_id);
create index if not exists videos_script_id_idx on public.videos (script_id);
create index if not exists voiceovers_user_id_idx on public.voiceovers (user_id);
