-- Recovery: removes everything the migration created. This DELETES saved guide snapshots and usage records.
begin;
drop function if exists public.reserve_generation(text);
drop function if exists public.finish_generation(uuid, numeric, text);
drop table if exists public.generation_runs;
drop table if exists public.generation_limits;
drop table if exists public.guide_snapshots;      -- its triggers go with it
drop function if exists public.reject_snapshot_change();
commit;
