-- Réécriture des URL Storage du projet cloud (arrêté le 23/12/2026) vers le Supabase du VPS.
--   https://yfggrceynzcwklbxhgix.supabase.co/storage/v1/  ->  https://supabase.ecomfy.cloud/storage/v1/
-- Toutes les colonnes text, varchar, json, jsonb et text[] du schéma public. Rien d'autre (l'historique des migrations
-- et les adresses /functions/v1/ ne sont pas touchés).
-- Déclencheurs coupés (session_replication_role = replica) : pas de updated_at modifié, pas de notification ni d'e-mail.
-- Une seule transaction : en cas d'erreur, rien n'est modifié. Comptage avant et après ; la transaction échoue s'il reste
-- une occurrence.
--   docker exec -i supabase-db psql -U postgres -v ON_ERROR_STOP=1 < vps-rewrite-storage-urls.sql
begin;
set local session_replication_role = replica;

create temp table url_rewrite_log (tbl text, col text, avant bigint, apres bigint) on commit drop;

do $$
declare
  old_p constant text := 'https://yfggrceynzcwklbxhgix.supabase.co/storage/v1/';
  new_p constant text := 'https://supabase.ecomfy.cloud/storage/v1/';
  r record; n_before bigint; n_after bigint; expr text; cond text;
begin
  for r in
    select c.table_name, c.column_name, c.data_type, c.udt_name
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
    where c.table_schema = 'public'
      and (c.data_type in ('text', 'character varying', 'json', 'jsonb') or (c.data_type = 'ARRAY' and c.udt_name in ('_text', '_varchar')))
  loop
    if r.data_type in ('text', 'character varying') then
      cond := format('position(%L in %I) > 0', old_p, r.column_name);
      expr := format('replace(%I, %L, %L)', r.column_name, old_p, new_p);
    elsif r.data_type = 'ARRAY' then
      cond := format('position(%L in array_to_string(%I, chr(1))) > 0', old_p, r.column_name);
      expr := format('(select array_agg(replace(x, %L, %L) order by o) from unnest(%I) with ordinality u(x, o))', old_p, new_p, r.column_name);
    else
      cond := format('position(%L in %I::text) > 0', old_p, r.column_name);
      expr := format('replace(%I::text, %L, %L)::%s', r.column_name, old_p, new_p, r.data_type);
    end if;
    execute format('select count(*) from public.%I where %s', r.table_name, cond) into n_before;
    if n_before > 0 then
      execute format('update public.%I set %I = %s where %s', r.table_name, r.column_name, expr, cond);
      execute format('select count(*) from public.%I where %s', r.table_name, cond) into n_after;
      insert into url_rewrite_log values (r.table_name, r.column_name, n_before, n_after);
    end if;
  end loop;
end $$;

select tbl as table, col as colonne, avant as lignes_avant, apres as lignes_apres from url_rewrite_log order by avant desc;

do $$ declare restant bigint; begin
  select coalesce(sum(apres), 0) into restant from url_rewrite_log;
  if restant > 0 then raise exception 'Il reste % ligne(s) avec l''ancienne adresse : annulé', restant; end if;
  raise notice 'Réécriture terminée : % ligne(s) modifiée(s), 0 restante', (select coalesce(sum(avant), 0) from url_rewrite_log);
end $$;

commit;
