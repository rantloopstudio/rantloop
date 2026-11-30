-- Keep trigger helper functions out of the exposed RPC surface.
-- Explicit empty search_path prevents object shadowing; referenced tables are schema-qualified.
alter function public.set_updated_at() set search_path = '';
alter function public.handle_new_user() set search_path = '';
revoke all on function public.handle_new_user() from public;
revoke all on function public.handle_new_user() from anon;
revoke all on function public.handle_new_user() from authenticated;
