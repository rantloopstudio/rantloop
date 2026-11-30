-- Allow scheduled production to optionally publish automatically after rendering.
alter table public.automation_settings
  add column if not exists auto_publish boolean not null default false;

comment on column public.automation_settings.auto_publish is
  'When true, scheduled videos are published to connected platforms after rendering succeeds.';
