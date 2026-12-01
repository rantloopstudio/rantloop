-- Persist a per-workspace master gain for the rendered audio mix.
-- The live project received this column before the migration file was committed.
alter table public.automation_settings
  add column if not exists master_volume_percent numeric not null default 150
  check (master_volume_percent between 50 and 200);
