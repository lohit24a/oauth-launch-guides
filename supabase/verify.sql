-- Read-only checks after applying the migration. Expected results are in the comments.

-- 1. all three tables have row level security on (expect three rows, all true)
select relname, relrowsecurity from pg_class
where relnamespace = 'public'::regnamespace and relname in ('guide_snapshots', 'generation_limits', 'generation_runs') order by 1;

-- 2. table privileges (expect exactly ONE row: guide_snapshots | service_role | INSERT,SELECT)
select table_name, grantee, string_agg(privilege_type, ',' order by privilege_type) as privileges
from information_schema.role_table_grants
where table_schema = 'public' and table_name in ('guide_snapshots', 'generation_limits', 'generation_runs')
  and grantee in ('anon', 'authenticated', 'service_role')
group by 1, 2 order by 1, 2;

-- 3. function execution (expect anon false, authenticated false, service_role true for both)
select proname,
       has_function_privilege('anon', oid, 'execute') as anon,
       has_function_privilege('authenticated', oid, 'execute') as authenticated,
       has_function_privilege('service_role', oid, 'execute') as service_role
from pg_proc where pronamespace = 'public'::regnamespace and proname in ('reserve_generation', 'finish_generation') order by 1;

-- 4. limits (expect enabled = false, 3, 8, 2, 0.5000, 1.0000, 1.0000, 300)
select * from public.generation_limits;
