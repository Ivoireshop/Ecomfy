-- Test de 20261210100000_academy_authoring_rights.sql (création de formations réservée aux fondateurs / co-fondateurs).
-- Base JETABLE uniquement (scripts/replay-migrations.sh --keep, conteneur "ecomfy-replay", toutes migrations rejouées).
-- Lancer : docker cp supabase/tests/academy_authoring_rights.sql ecomfy-replay:/t.sql
--          docker exec ecomfy-replay psql -U postgres -h localhost -d postgres -1 -v ON_ERROR_STOP=1 -f /t.sql
-- Attendu : « (0 échecs) » ; tout est annulé par le RAISE EXCEPTION final.

CREATE TEMP TABLE _t (n serial, label text, ok boolean, detail text);
GRANT ALL ON _t TO PUBLIC;
GRANT USAGE ON SEQUENCE _t_n_seq TO PUBLIC;
CREATE FUNCTION pg_temp.chk(l text, c boolean, d text DEFAULT '') RETURNS void LANGUAGE sql AS
$$ INSERT INTO _t(label, ok, detail) VALUES (l, COALESCE(c, false), d) $$;

-- Exécute p_sql sous le rôle authenticated (p_uid) ou anon (p_uid NULL).
-- Renvoie le nombre de lignes touchées, ou -1 si refusé (droits / RLS).
CREATE FUNCTION pg_temp.run_as(p_uid uuid, p_sql text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', COALESCE(p_uid::text, ''), true);
  IF p_uid IS NULL THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN
    EXECUTE p_sql;
    GET DIAGNOSTICS n = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege OR check_violation THEN
    n := -1;
  END;
  RESET ROLE;
  RETURN n;
END $$;

-- Lecture : nombre de lignes visibles.
CREATE FUNCTION pg_temp.count_as(p_uid uuid, p_sql text) RETURNS int LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', COALESCE(p_uid::text, ''), true);
  IF p_uid IS NULL THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN
    EXECUTE 'SELECT count(*) FROM (' || p_sql || ') q' INTO n;
  EXCEPTION WHEN insufficient_privilege THEN
    n := -1;
  END;
  RESET ROLE;
  RETURN n;
END $$;

DO $$
DECLARE
  v_f  uuid := gen_random_uuid();  -- fondateur
  v_cf uuid := gen_random_uuid();  -- co-fondateur
  v_m  uuid := gen_random_uuid();  -- marchand
  v_o  uuid := gen_random_uuid();  -- ancien propriétaire (formation créée avant la règle)
  v_sh uuid := gen_random_uuid();  -- actionnaire (menu fondateur, mais pas auteur)
  c_f uuid := gen_random_uuid(); c_o uuid := gen_random_uuid(); c_new uuid;
  m_f uuid := gen_random_uuid(); m_o uuid := gen_random_uuid();
  n int; r jsonb;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_f, 'f@academie-l1.test'), (v_cf, 'cf@academie-l1.test'), (v_m, 'm@academie-l1.test'), (v_o, 'o@academie-l1.test'), (v_sh, 'sh@academie-l1.test');
  INSERT INTO public.user_roles (user_id, role) VALUES (v_f, 'founder'), (v_cf, 'co_founder');
  BEGIN
    INSERT INTO public.user_roles (user_id, role) VALUES (v_sh, 'shareholder');
  EXCEPTION WHEN others THEN NULL; -- rôle absent de l'enum sur certaines bases
  END;

  -- Données de départ (en superutilisateur) : une formation du fondateur, une d'un ancien propriétaire
  INSERT INTO public.courses (id, title, user_id, is_published, category, price) VALUES
    (c_f, 'Formation fondateur', v_f, false, 'formation', 0),
    (c_o, 'Formation ancienne', v_o, true, 'formation', 0);
  INSERT INTO public.course_modules (id, course_id, title, module_order, is_published) VALUES
    (m_f, c_f, 'Module F', 1, true), (m_o, c_o, 'Module O', 1, true);
  INSERT INTO public.module_contents (module_id, title, content_type, content_order) VALUES
    (m_f, 'Leçon F', 'video', 1), (m_o, 'Leçon O', 'video', 1);

  -- 1. Fonctions de droits
  PERFORM set_config('request.jwt.claim.sub', v_f::text, true); SET LOCAL ROLE authenticated;
  r := public.my_course_rights(); RESET ROLE;
  PERFORM pg_temp.chk('fondateur : can_author et is_admin', (r->>'can_author')::bool AND (r->>'is_admin')::bool, r::text);
  PERFORM set_config('request.jwt.claim.sub', v_cf::text, true); SET LOCAL ROLE authenticated;
  r := public.my_course_rights(); RESET ROLE;
  PERFORM pg_temp.chk('co-fondateur : can_author et is_admin', (r->>'can_author')::bool AND (r->>'is_admin')::bool, r::text);
  PERFORM set_config('request.jwt.claim.sub', v_m::text, true); SET LOCAL ROLE authenticated;
  r := public.my_course_rights(); RESET ROLE;
  PERFORM pg_temp.chk('marchand : ni auteur ni admin', NOT (r->>'can_author')::bool AND NOT (r->>'is_admin')::bool, r::text);
  PERFORM set_config('request.jwt.claim.sub', v_sh::text, true); SET LOCAL ROLE authenticated;
  r := public.my_course_rights(); RESET ROLE;
  PERFORM pg_temp.chk('actionnaire : pas auteur', NOT (r->>'can_author')::bool, r::text);
  PERFORM set_config('request.jwt.claim.sub', '', true); SET LOCAL ROLE anon;
  BEGIN
    PERFORM public.my_course_rights(); RESET ROLE;
    PERFORM pg_temp.chk('anonyme : my_course_rights interdit', false, 'aucune erreur');
  EXCEPTION WHEN insufficient_privilege THEN RESET ROLE; PERFORM pg_temp.chk('anonyme : my_course_rights interdit', true);
  END;

  -- 2. Création de formation
  n := pg_temp.run_as(v_m, format($q$INSERT INTO public.courses (title, user_id) VALUES ('Pirate', %L)$q$, v_m));
  PERFORM pg_temp.chk('marchand ne crée pas de formation', n = -1, n::text);
  n := pg_temp.run_as(v_sh, format($q$INSERT INTO public.courses (title, user_id) VALUES ('Pirate', %L)$q$, v_sh));
  PERFORM pg_temp.chk('actionnaire ne crée pas de formation', n = -1, n::text);
  n := pg_temp.run_as(v_o, format($q$INSERT INTO public.courses (title, user_id) VALUES ('Pirate', %L)$q$, v_o));
  PERFORM pg_temp.chk('ancien propriétaire ne crée plus de formation', n = -1, n::text);
  n := pg_temp.run_as(NULL, $q$INSERT INTO public.courses (title) VALUES ('Pirate')$q$);
  PERFORM pg_temp.chk('anonyme ne crée pas de formation', n = -1, n::text);
  n := pg_temp.run_as(v_f, format($q$INSERT INTO public.courses (title, user_id) VALUES ('Nouvelle F', %L)$q$, v_f));
  PERFORM pg_temp.chk('fondateur crée une formation', n = 1, n::text);
  n := pg_temp.run_as(v_cf, format($q$INSERT INTO public.courses (title, user_id) VALUES ('Nouvelle CF', %L)$q$, v_cf));
  PERFORM pg_temp.chk('co-fondateur crée une formation', n = 1, n::text);
  n := pg_temp.run_as(v_f, format($q$INSERT INTO public.courses (title, user_id) VALUES ('Au nom d''un autre', %L)$q$, v_m));
  PERFORM pg_temp.chk('fondateur ne crée pas au nom d''un autre compte', n = -1, n::text);
  SELECT count(*) INTO n FROM public.courses WHERE title = 'Pirate';
  PERFORM pg_temp.chk('aucune formation pirate en base', n = 0, n::text);

  -- 3. Modification / publication / suppression
  n := pg_temp.run_as(v_m, format($q$UPDATE public.courses SET is_published = true WHERE id = %L$q$, c_f));
  PERFORM pg_temp.chk('marchand ne publie pas la formation du fondateur', n <= 0, n::text);
  n := pg_temp.run_as(v_o, format($q$UPDATE public.courses SET title = 'Modifiée' WHERE id = %L$q$, c_o));
  PERFORM pg_temp.chk('ancien propriétaire ne modifie plus sa formation', n <= 0, n::text);
  n := pg_temp.run_as(v_o, format($q$DELETE FROM public.courses WHERE id = %L$q$, c_o));
  PERFORM pg_temp.chk('ancien propriétaire ne supprime plus sa formation', n <= 0, n::text);
  n := pg_temp.run_as(v_cf, format($q$UPDATE public.courses SET is_published = true WHERE id = %L$q$, c_f));
  PERFORM pg_temp.chk('co-fondateur publie la formation du fondateur', n = 1, n::text);
  n := pg_temp.run_as(v_f, format($q$UPDATE public.courses SET title = 'Reprise' WHERE id = %L$q$, c_o));
  PERFORM pg_temp.chk('fondateur reprend une ancienne formation', n = 1, n::text);
  SELECT count(*) INTO n FROM public.courses WHERE id = c_o AND user_id = v_o;
  PERFORM pg_temp.chk('propriétaire de l''ancienne formation inchangé', n = 1, n::text);

  -- 4. Lecture
  n := pg_temp.count_as(v_o, format('SELECT 1 FROM public.courses WHERE id = %L', c_o));
  PERFORM pg_temp.chk('ancien propriétaire lit toujours sa formation', n = 1, n::text);
  n := pg_temp.count_as(v_o, format('SELECT 1 FROM public.course_modules WHERE course_id = %L', c_o));
  PERFORM pg_temp.chk('ancien propriétaire lit ses modules', n = 1, n::text);
  n := pg_temp.count_as(v_o, format('SELECT 1 FROM public.module_contents WHERE module_id = %L', m_o));
  PERFORM pg_temp.chk('ancien propriétaire lit ses contenus', n = 1, n::text);
  UPDATE public.courses SET is_published = false WHERE id = c_f;
  n := pg_temp.count_as(v_m, format('SELECT 1 FROM public.courses WHERE id = %L', c_f));
  PERFORM pg_temp.chk('marchand ne voit pas un brouillon', n = 0, n::text);
  n := pg_temp.count_as(v_m, format('SELECT 1 FROM public.courses WHERE id = %L', c_o));
  PERFORM pg_temp.chk('marchand voit une formation publiée', n = 1, n::text);
  n := pg_temp.count_as(NULL, format('SELECT id FROM public.courses WHERE id = %L', c_o));
  PERFORM pg_temp.chk('anonyme voit une formation publiée', n = 1, n::text);
  n := pg_temp.count_as(v_cf, format('SELECT 1 FROM public.courses WHERE id = %L', c_f));
  PERFORM pg_temp.chk('co-fondateur voit le brouillon du fondateur', n = 1, n::text);
  n := pg_temp.count_as(v_m, format('SELECT 1 FROM public.course_modules WHERE course_id = %L', c_o));
  PERFORM pg_temp.chk('marchand sans accès ne lit pas les modules', n = 0, n::text);

  -- 5. Modules
  n := pg_temp.run_as(v_m, format($q$INSERT INTO public.course_modules (course_id, title, module_order) VALUES (%L, 'Pirate', 9)$q$, c_f));
  PERFORM pg_temp.chk('marchand n''ajoute pas de module', n = -1, n::text);
  n := pg_temp.run_as(v_o, format($q$INSERT INTO public.course_modules (course_id, title, module_order) VALUES (%L, 'Pirate', 9)$q$, c_o));
  PERFORM pg_temp.chk('ancien propriétaire n''ajoute plus de module', n = -1, n::text);
  n := pg_temp.run_as(v_o, format($q$UPDATE public.course_modules SET title = 'X' WHERE id = %L$q$, m_o));
  PERFORM pg_temp.chk('ancien propriétaire ne modifie plus ses modules', n <= 0, n::text);
  n := pg_temp.run_as(v_cf, format($q$INSERT INTO public.course_modules (course_id, title, module_order) VALUES (%L, 'Module CF', 2)$q$, c_f));
  PERFORM pg_temp.chk('co-fondateur ajoute un module à la formation du fondateur', n = 1, n::text);
  n := pg_temp.run_as(v_f, format($q$UPDATE public.course_modules SET title = 'Module F2' WHERE id = %L$q$, m_f));
  PERFORM pg_temp.chk('fondateur modifie son module', n = 1, n::text);

  -- 6. Contenus
  n := pg_temp.run_as(v_m, format($q$INSERT INTO public.module_contents (module_id, title, content_type, content_order) VALUES (%L, 'Pirate', 'video', 9)$q$, m_f));
  PERFORM pg_temp.chk('marchand n''ajoute pas de contenu', n = -1, n::text);
  n := pg_temp.run_as(v_o, format($q$UPDATE public.module_contents SET title = 'X' WHERE module_id = %L$q$, m_o));
  PERFORM pg_temp.chk('ancien propriétaire ne modifie plus ses contenus', n <= 0, n::text);
  n := pg_temp.run_as(v_cf, format($q$INSERT INTO public.module_contents (module_id, title, content_type, content_order) VALUES (%L, 'Leçon CF', 'video', 2)$q$, m_f));
  PERFORM pg_temp.chk('co-fondateur ajoute un contenu', n = 1, n::text);
  n := pg_temp.run_as(v_f, format($q$DELETE FROM public.module_contents WHERE module_id = %L AND title = 'Leçon CF'$q$, m_f));
  PERFORM pg_temp.chk('fondateur supprime un contenu', n = 1, n::text);

  -- 7. Ouverture future : un auteur non administrateur ne gérerait que SES formations (simulation)
  CREATE OR REPLACE FUNCTION public.can_author_courses(p_uid uuid DEFAULT auth.uid())
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
  AS $f$ SELECT public.is_course_admin(p_uid) OR p_uid = (SELECT id FROM auth.users WHERE email = 'm@academie-l1.test') $f$;
  n := pg_temp.run_as(v_m, format($q$INSERT INTO public.courses (title, user_id) VALUES ('Formation M', %L)$q$, v_m));
  PERFORM pg_temp.chk('ouverture : auteur crée sa formation', n = 1, n::text);
  n := pg_temp.run_as(v_m, $q$UPDATE public.courses SET title = 'Formation M2' WHERE title = 'Formation M'$q$);
  PERFORM pg_temp.chk('ouverture : auteur modifie sa formation', n = 1, n::text);
  n := pg_temp.run_as(v_m, format($q$UPDATE public.courses SET title = 'Volée' WHERE id = %L$q$, c_f));
  PERFORM pg_temp.chk('ouverture : auteur ne touche pas celle du fondateur', n <= 0, n::text);
  n := pg_temp.run_as(v_m, format($q$UPDATE public.courses SET user_id = %L WHERE title = 'Formation M2'$q$, v_o));
  PERFORM pg_temp.chk('ouverture : auteur ne cède pas sa formation', n = -1, n::text);
  n := pg_temp.run_as(v_m, format($q$INSERT INTO public.course_modules (course_id, title, module_order) VALUES (%L, 'Pirate', 9)$q$, c_f));
  PERFORM pg_temp.chk('ouverture : auteur n''ajoute pas de module chez le fondateur', n = -1, n::text);
END $$;

DO $$
DECLARE rep text; fails int;
BEGIN
  SELECT count(*) INTO fails FROM _t WHERE NOT ok;
  SELECT string_agg(format('%s %s%s', CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END, label, CASE WHEN ok THEN '' ELSE ' :: ' || detail END), E'\n' ORDER BY n) INTO rep FROM _t;
  RAISE EXCEPTION E'\n%\n(% échecs, % contrôles)', rep, fails, (SELECT count(*) FROM _t);
END $$;
