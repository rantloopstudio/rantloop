-- Prevent multiple active or finished videos for the same script.
-- Failed attempts remain in history and are reused by the Worker on retry.
update public.render_jobs r
set status = 'failed',
    error = coalesce(r.error, 'Voiceover generation failed before rendering could start.'),
    updated_at = now()
from public.videos v
join public.voiceovers vo on vo.id = v.voiceover_id
where r.video_id = v.id
  and r.status in ('queued', 'dispatched', 'running')
  and vo.status = 'failed';

update public.videos v
set status = 'failed',
    error = coalesce(v.error, 'Voiceover generation failed. Retry will reuse this video record.'),
    updated_at = now()
from public.voiceovers vo
where vo.id = v.voiceover_id
  and vo.status = 'failed'
  and v.status in ('queued', 'rendering');

create unique index if not exists videos_one_active_or_rendered_per_script
  on public.videos (script_id)
  where status in ('queued', 'rendering', 'rendered');

create unique index if not exists render_jobs_one_active_per_video
  on public.render_jobs (video_id)
  where status in ('queued', 'dispatched', 'running');
