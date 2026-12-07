-- OAuth Launch Guides: immutable guide snapshots and deployment-wide rate/spend control.
-- Apply once in the SQL Editor of the Supabase project "oauth-launch-guides". One transaction: any error rolls back all of it.
begin;

-- ---------- frozen guide snapshots ----------
create table public.guide_snapshots (
  share_id        text        primary key check (share_id ~ '^[A-Za-z0-9_-]{22,64}$'),
  schema_version  smallint    not null check (schema_version = 1),
  created_at      timestamptz not null default now(),
  evaluation_date date        not null,
  review_status   text        not null check (review_status in ('ai_generated', 'reviewed')),
  curated_slug    text        check (curated_slug ~ '^[a-z0-9-]{2,60}$'),
  curated_version integer     check (curated_version > 0),
  app_name        text        not null check (char_length(app_name) between 1 and 120),
  app_provider    text        check (char_length(app_provider) <= 200),
  homepage_url    text        not null check (homepage_url like 'https://%' and char_length(homepage_url) <= 500
                                              and homepage_url !~* '^https://([^/]*\.)?(localhost|test|example|invalid)(:[0-9]+)?(/|$)'),
  entity_key      text        not null check (char_length(entity_key) between 1 and 300),
  scenario        jsonb       not null default '{}'::jsonb,
  snapshot        jsonb       not null check (octet_length(snapshot::text) < 1048576),
  content_sha256  text        not null unique check (content_sha256 ~ '^[0-9a-f]{64}$'),
  constraint reviewed_means_curated check ((review_status = 'reviewed') = (curated_slug is not null and curated_version is not null))
);

alter table public.guide_snapshots enable row level security;               -- no policies: nothing for anon/authenticated
revoke all on table public.guide_snapshots from public, anon, authenticated, service_role;
grant select, insert on table public.guide_snapshots to service_role;       -- server only; no update, delete or truncate

create function public.reject_snapshot_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'guide snapshots are immutable';
end $$;
revoke all on function public.reject_snapshot_change() from public, anon, authenticated;

create trigger guide_snapshots_immutable before update or delete on public.guide_snapshots
  for each row execute function public.reject_snapshot_change();
create trigger guide_snapshots_no_truncate before truncate on public.guide_snapshots
  for each statement execute function public.reject_snapshot_change();

-- ---------- rate, concurrency and spending control ----------
create table public.generation_limits (
  id                      boolean       primary key default true check (id),
  enabled                 boolean       not null default false,
  per_visitor_hour        integer       not null check (per_visitor_hour >= 0),
  per_visitor_day         integer       not null check (per_visitor_day >= 0),
  max_concurrent          integer       not null check (max_concurrent >= 0),
  run_reserve_usd         numeric(8,4)  not null check (run_reserve_usd > 0),
  daily_usd               numeric(8,4)  not null check (daily_usd >= 0),
  total_usd               numeric(8,4)  not null check (total_usd >= 0),
  reservation_ttl_seconds integer       not null check (reservation_ttl_seconds between 60 and 3600)
);
-- paid research starts DISABLED; amounts are estimates, not a billing cap
insert into public.generation_limits values (true, false, 3, 8, 2, 0.50, 1.00, 1.00, 300);

create table public.generation_runs (
  id           uuid          primary key default gen_random_uuid(),
  visitor_hash text          not null check (visitor_hash ~ '^[0-9a-f]{64}$'),  -- keyed hash, never an address
  started_at   timestamptz   not null default now(),
  expires_at   timestamptz   not null,
  finished_at  timestamptz,
  reserved_usd numeric(8,4)  not null,
  actual_usd   numeric(10,6) check (actual_usd >= 0),
  status       text          not null default 'running' check (status in ('running', 'completed', 'failed', 'cancelled'))
);
create index generation_runs_visitor_started on public.generation_runs (visitor_hash, started_at desc);
create index generation_runs_started on public.generation_runs (started_at desc);

alter table public.generation_limits enable row level security;
alter table public.generation_runs enable row level security;
-- no API role may read or change the limits or the counters directly; only the two functions below can
revoke all on table public.generation_limits, public.generation_runs from public, anon, authenticated, service_role;

create function public.reserve_generation(p_visitor_hash text)
returns table (ok boolean, reservation_id uuid, reason text)
language plpgsql security definer set search_path = '' as $$
declare
  l public.generation_limits%rowtype;
  v_id uuid;
  v_day numeric;
  v_total numeric;
begin
  if p_visitor_hash is null or p_visitor_hash !~ '^[0-9a-f]{64}$' then
    return query select false, null::uuid, 'refused'::text; return;
  end if;
  -- one reservation at a time across every server instance, so concurrent requests cannot both pass a limit
  perform pg_advisory_xact_lock(hashtext('oauth_launch_guides.generation'));
  select * into l from public.generation_limits where id;
  if not found or not l.enabled then
    return query select false, null::uuid, 'disabled'::text; return;
  end if;
  if (select count(*) from public.generation_runs r where r.visitor_hash = p_visitor_hash and r.started_at > now() - interval '1 hour') >= l.per_visitor_hour then
    return query select false, null::uuid, 'visitor_hour_limit'::text; return;
  end if;
  if (select count(*) from public.generation_runs r where r.visitor_hash = p_visitor_hash and r.started_at > now() - interval '24 hours') >= l.per_visitor_day then
    return query select false, null::uuid, 'visitor_day_limit'::text; return;
  end if;
  if (select count(*) from public.generation_runs r where r.status = 'running' and r.expires_at > now()) >= l.max_concurrent then
    return query select false, null::uuid, 'concurrency_limit'::text; return;
  end if;
  -- unfinished, expired or interrupted runs keep their FULL reservation until they are reconciled
  select coalesce(sum(coalesce(r.actual_usd, r.reserved_usd)), 0) into v_day from public.generation_runs r where r.started_at > now() - interval '24 hours';
  select coalesce(sum(coalesce(r.actual_usd, r.reserved_usd)), 0) into v_total from public.generation_runs r;
  if v_day + l.run_reserve_usd > l.daily_usd then
    return query select false, null::uuid, 'daily_budget'::text; return;
  end if;
  if v_total + l.run_reserve_usd > l.total_usd then
    return query select false, null::uuid, 'total_budget'::text; return;
  end if;
  insert into public.generation_runs (visitor_hash, expires_at, reserved_usd)
  values (p_visitor_hash, now() + make_interval(secs => l.reservation_ttl_seconds), l.run_reserve_usd)
  returning id into v_id;
  return query select true, v_id, ''::text;
end $$;

create function public.finish_generation(p_id uuid, p_actual_usd numeric, p_status text)
returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_actual_usd is null or p_actual_usd < 0 or p_status not in ('completed', 'failed', 'cancelled') then
    return false;
  end if;
  update public.generation_runs r
     set actual_usd = p_actual_usd, status = p_status, finished_at = now()
   where r.id = p_id and r.status = 'running';   -- finalizes once; a late reconciliation is allowed
  return found;
end $$;

revoke all on function public.reserve_generation(text) from public, anon, authenticated;
revoke all on function public.finish_generation(uuid, numeric, text) from public, anon, authenticated;
grant execute on function public.reserve_generation(text) to service_role;
grant execute on function public.finish_generation(uuid, numeric, text) to service_role;

commit;
