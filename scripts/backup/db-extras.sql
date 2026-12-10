-- Ce que « supabase db dump » n'exporte pas ou qu'il faut pouvoir contrôler. LECTURE SEULE.
-- Sortie : une ligne, colonne « snapshot » (supabase db query, sans mot de passe).
select jsonb_build_object(
  'server_version', current_setting('server_version'),
  'extensions', (select coalesce(jsonb_agg(jsonb_build_object('name', extname, 'version', extversion,
                   'schema', extnamespace::regnamespace::text) order by extname), '[]') from pg_extension),
  'schemas', (select jsonb_agg(nspname order by nspname) from pg_namespace
                where nspname not like 'pg\_%' and nspname <> 'information_schema'),
  'cron_jobs', (select coalesce(jsonb_agg(to_jsonb(j) order by j.jobid), '[]') from cron.job j),
  'publications', (select coalesce(jsonb_agg(jsonb_build_object('publication', pubname, 'schema', schemaname,
                     'table', tablename) order by pubname, schemaname, tablename), '[]') from pg_publication_tables),
  'buckets', (select coalesce(jsonb_agg(to_jsonb(b) order by b.id), '[]') from storage.buckets b),
  -- Nombre exact de lignes par table, pour comparer après restauration.
  'row_counts', (select jsonb_object_agg(schemaname || '.' || tablename,
                   (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', schemaname, tablename),
                     false, true, '')))[1]::text::bigint)
                 from pg_tables
                 where schemaname in ('public', 'auth', 'storage', 'supabase_migrations', 'pgmq')
                   and has_table_privilege(format('%I.%I', schemaname, tablename), 'select'))
) as snapshot;
