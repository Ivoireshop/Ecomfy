-- Test de 20261210110000_academy_unified_model.sql (catalogue, accès gratuit / achat / Pass Premium, progression).
-- Base JETABLE uniquement (scripts/replay-migrations.sh --keep, conteneur "ecomfy-replay", toutes migrations rejouées).
-- Lancer : docker cp supabase/tests/academy_unified_model.sql ecomfy-replay:/t.sql
--          docker exec ecomfy-replay psql -U postgres -h localhost -d postgres -1 -v ON_ERROR_STOP=1 -f /t.sql
-- Attendu : « (0 échecs) » ; tout est annulé par le RAISE EXCEPTION final.

CREATE TEMP TABLE _t (n serial, label text, ok boolean, detail text);
GRANT ALL ON _t TO PUBLIC;
GRANT USAGE ON SEQUENCE _t_n_seq TO PUBLIC;
CREATE FUNCTION pg_temp.chk(l text, c boolean, d text DEFAULT '') RETURNS void LANGUAGE sql AS
$$ INSERT INTO _t(label, ok, detail) VALUES (l, COALESCE(c, false), d) $$;

-- Exécute une requête de lecture sous un compte et renvoie le résultat en jsonb (NULL si refusé).
CREATE FUNCTION pg_temp.q_as(p_uid uuid, p_sql text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE j jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', COALESCE(p_uid::text, ''), true);
  IF p_uid IS NULL THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN
    EXECUTE 'SELECT COALESCE(jsonb_agg(to_jsonb(q)), ''[]''::jsonb) FROM (' || p_sql || ') q' INTO j;
  EXCEPTION WHEN insufficient_privilege THEN j := NULL;
  END;
  RESET ROLE;
  RETURN j;
END $$;

-- Exécute une instruction sous un compte ; renvoie 'ok' ou le code d'erreur.
CREATE FUNCTION pg_temp.do_as(p_uid uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE res text := 'ok';
BEGIN
  PERFORM set_config('request.jwt.claim.sub', COALESCE(p_uid::text, ''), true);
  IF p_uid IS NULL THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN others THEN res := SQLSTATE;
  END;
  RESET ROLE;
  RETURN res;
END $$;

CREATE FUNCTION pg_temp.row_of(j jsonb, k text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT e FROM jsonb_array_elements(j) e WHERE e->>'academy_key' = k LIMIT 1
$$;

DO $$
DECLARE
  v_f uuid := gen_random_uuid();   -- fondateur
  v_m uuid := gen_random_uuid();   -- marchand sans abonnement
  v_p uuid := gen_random_uuid();   -- abonné Pass Premium actif
  v_e uuid := gen_random_uuid();   -- abonné Pass Premium expiré
  v_pro uuid := gen_random_uuid(); -- abonné Pro (pas Premium Académie)
  v_b uuid := gen_random_uuid();   -- acheteur à l'unité de Q
  c_p uuid; c_q uuid; c_d uuid; c_lms uuid;
  l_free uuid; l_p uuid; l_q uuid; m_tmp uuid;
  j jsonb; r jsonb; s text; n int;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_f, 'f@academie-l2.test'), (v_m, 'm@academie-l2.test'), (v_p, 'p@academie-l2.test'), (v_e, 'e@academie-l2.test'),
    (v_pro, 'pro@academie-l2.test'), (v_b, 'b@academie-l2.test');
  INSERT INTO public.user_roles (user_id, role) VALUES (v_f, 'founder');
  INSERT INTO public.subscriptions (user_id, status, plan_code, start_date, end_date) VALUES
    (v_p,   'active', 'premium_academy_pro', now() - interval '1 day', now() + interval '29 days'),
    (v_e,   'active', 'premium_academy_pro', now() - interval '40 days', now() - interval '1 day'),
    (v_pro, 'active', 'pro_monthly',         now() - interval '1 day', now() + interval '29 days')
  -- un déclencheur crée déjà une ligne d'abonnement par compte
  ON CONFLICT (user_id) DO UPDATE SET status = EXCLUDED.status, plan_code = EXCLUDED.plan_code,
     start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date;

  -- Formations de test : P payante incluse au Pass, Q payante hors Pass, D brouillon, LMS hors Académie
  INSERT INTO public.courses (title, user_id, is_academy, academy_key, academy_category, academy_status, price, included_in_premium, sort_order)
  VALUES ('Payante incluse', v_f, true, 't-p', 'facebook', 'published', 5000, true, 100) RETURNING id INTO c_p;
  INSERT INTO public.courses (title, user_id, is_academy, academy_key, academy_category, academy_status, price, included_in_premium, sort_order)
  VALUES ('Payante hors Pass', v_f, true, 't-q', 'sales', 'published', 5000, false, 110) RETURNING id INTO c_q;
  INSERT INTO public.courses (title, user_id, is_academy, academy_key, academy_category, academy_status, sort_order)
  VALUES ('Brouillon', v_f, true, 't-d', 'ecomfy', 'draft', 120) RETURNING id INTO c_d;
  INSERT INTO public.courses (title, user_id, is_published, price, category)
  VALUES ('LMS gratuite', v_f, true, 0, 'formation') RETURNING id INTO c_lms;

  INSERT INTO public.course_modules (course_id, title, module_order, is_published) VALUES (c_p, 'M', 1, true) RETURNING id INTO m_tmp;
  INSERT INTO public.module_contents (module_id, title, content_type, content_url, duration_minutes, content_order)
  VALUES (m_tmp, 'L', 'video', 'https://youtu.be/PPPPPPPPPPP', 20, 1) RETURNING id INTO l_p;
  INSERT INTO public.course_modules (course_id, title, module_order, is_published) VALUES (c_q, 'M', 1, true) RETURNING id INTO m_tmp;
  INSERT INTO public.module_contents (module_id, title, content_type, content_url, duration_minutes, content_order)
  VALUES (m_tmp, 'L', 'video', 'https://youtu.be/QQQQQQQQQQQ', 25, 1) RETURNING id INTO l_q;
  INSERT INTO public.module_contents (module_id, title, content_type, content_url, duration_minutes, content_order)
  VALUES (m_tmp, 'L2', 'video', 'https://youtu.be/QQQQQQQQQQ2', 5, 2);
  INSERT INTO public.course_modules (course_id, title, module_order, is_published) VALUES (c_d, 'M', 1, true) RETURNING id INTO m_tmp;
  INSERT INTO public.module_contents (module_id, title, content_type, content_url, content_order)
  VALUES (m_tmp, 'L', 'video', 'https://youtu.be/DDDDDDDDDDD', 1);
  INSERT INTO public.course_modules (course_id, title, module_order, is_published) VALUES (c_lms, 'M', 1, true) RETURNING id INTO m_tmp;
  INSERT INTO public.module_contents (module_id, title, content_type, content_url, content_order)
  VALUES (m_tmp, 'L', 'video', 'https://youtu.be/LLLLLLLLLLL', 1);

  -- Achat de Q par v_b (accès comme le crée le paiement)
  INSERT INTO public.enrollments (id, course_id, student_name, student_email, payment_status)
  VALUES (gen_random_uuid(), c_q, 'Acheteur', 'b@academie-l2.test', 'pending');
  UPDATE public.enrollments SET payment_status = 'paid' WHERE course_id = c_q AND student_email = 'b@academie-l2.test';
  SELECT count(*) INTO n FROM public.student_access WHERE user_id = v_b AND course_id = c_q AND is_active;
  PERFORM pg_temp.chk('achat payé : accès créé par le déclencheur existant', n = 1, n::text);

  SELECT mc.id INTO l_free FROM public.module_contents mc JOIN public.course_modules m ON m.id = mc.module_id
    JOIN public.courses c ON c.id = m.course_id WHERE c.academy_key = 'vid-ecomfy-config-main';

  -- 1. Reprise des 9 vidéos
  SELECT count(*) INTO n FROM public.courses WHERE academy_key LIKE 'vid-%';
  PERFORM pg_temp.chk('reprise : 9 contenus', n = 9, n::text);
  SELECT count(*) INTO n FROM public.courses WHERE academy_key LIKE 'vid-%' AND academy_status = 'published';
  PERFORM pg_temp.chk('reprise : 2 publiés', n = 2, n::text);
  SELECT count(*) INTO n FROM public.courses WHERE academy_key LIKE 'vid-%' AND academy_status = 'coming_soon' AND NOT is_published;
  PERFORM pg_temp.chk('reprise : 7 bientôt disponibles, non publiés', n = 7, n::text);
  PERFORM pg_temp.chk('reprise : création de boutique mise en avant',
    (SELECT is_featured FROM public.courses WHERE academy_key = 'vid-ecomfy-config-main'));

  -- 2. Catalogue d'un marchand sans abonnement
  j := pg_temp.q_as(v_m, 'SELECT * FROM public.academy_catalog()');
  PERFORM pg_temp.chk('marchand : catalogue = 9 + 2 payantes (sans brouillon)', jsonb_array_length(j) = 11, jsonb_array_length(j)::text);
  r := pg_temp.row_of(j, 'vid-ecomfy-config-main');
  PERFORM pg_temp.chk('marchand : tutoriel gratuit accessible avec vidéo',
    (r->>'has_access')::bool AND r->>'video_url' = 'https://youtu.be/XOfjv1oX7Dc' AND r->>'lesson_id' IS NOT NULL, r::text);
  PERFORM pg_temp.chk('marchand : durée « 15 min », 1 leçon', r->>'duration_label' = '15 min' AND (r->>'lesson_count')::int = 1, r::text);
  PERFORM pg_temp.chk('marchand : points clés et bouton d''action présents',
    jsonb_array_length(r->'key_points') = 4 AND r->>'action_route' = '/shop-manager', r::text);
  r := pg_temp.row_of(j, 'vid-fb-first-campaign');
  PERFORM pg_temp.chk('bientôt : visible, sans accès ni vidéo, durée conservée',
    r->>'status' = 'coming_soon' AND NOT (r->>'has_access')::bool AND r->>'video_url' IS NULL AND r->>'duration_label' = '18 min', r::text);
  r := pg_temp.row_of(j, 't-p');
  PERFORM pg_temp.chk('marchand : payante incluse sans accès, lien vidéo caché',
    NOT (r->>'has_access')::bool AND r->>'video_url' IS NULL AND r->>'lesson_id' IS NULL, r::text);
  PERFORM pg_temp.chk('payante : prix et inclusion renvoyés', (r->>'price')::numeric = 5000 AND (r->>'included_in_premium')::bool, r::text);
  PERFORM pg_temp.chk('brouillon absent du catalogue', pg_temp.row_of(j, 't-d') IS NULL);
  PERFORM pg_temp.chk('formation LMS hors Académie absente du catalogue',
    NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j) e WHERE e->>'id' = c_lms::text));
  PERFORM pg_temp.chk('ordre d''affichage respecté', j->0->>'academy_key' = 'vid-ecomfy-config-main', j->0->>'academy_key');

  -- 3. Pass Premium
  -- Formations / tutoriels (20261211100000) : les deux listes se complètent sans se recouvrir.
  PERFORM pg_temp.chk('types : formations + tutoriels = tout',
    jsonb_array_length(pg_temp.q_as(v_m, 'SELECT * FROM public.academy_catalog(p_kind => ''course'')'))
    + jsonb_array_length(pg_temp.q_as(v_m, 'SELECT * FROM public.academy_catalog(p_kind => ''tutorial'')'))
    = jsonb_array_length(pg_temp.q_as(v_m, 'SELECT * FROM public.academy_catalog()')));
  PERFORM pg_temp.chk('types : payante rangée en formation',
    pg_temp.row_of(pg_temp.q_as(v_m, 'SELECT * FROM public.academy_catalog(p_kind => ''course'')'), 't-p') IS NOT NULL);
  PERFORM pg_temp.chk('types : aucun tutoriel payant ni à plusieurs leçons',
    NOT EXISTS (SELECT 1 FROM jsonb_array_elements(pg_temp.q_as(v_m, 'SELECT * FROM public.academy_catalog(p_kind => ''tutorial'')')) e
                 WHERE (e->>'price')::numeric > 0 OR (e->>'lesson_count')::int > 1));

  r := pg_temp.row_of(pg_temp.q_as(v_p, 'SELECT * FROM public.academy_catalog()'), 't-p');
  PERFORM pg_temp.chk('Premium actif : accès à la payante incluse', (r->>'has_access')::bool AND r->>'video_url' IS NOT NULL, r::text);
  r := pg_temp.row_of(pg_temp.q_as(v_p, 'SELECT * FROM public.academy_catalog()'), 't-q');
  PERFORM pg_temp.chk('Premium actif : pas d''accès à la payante hors Pass', NOT (r->>'has_access')::bool, r::text);
  r := pg_temp.row_of(pg_temp.q_as(v_e, 'SELECT * FROM public.academy_catalog()'), 't-p');
  PERFORM pg_temp.chk('Premium expiré : pas d''accès', NOT (r->>'has_access')::bool, r::text);
  r := pg_temp.row_of(pg_temp.q_as(v_pro, 'SELECT * FROM public.academy_catalog()'), 't-p');
  PERFORM pg_temp.chk('abonnement Pro (pas Académie) : pas d''accès', NOT (r->>'has_access')::bool, r::text);

  -- 4. Achat à l'unité
  r := pg_temp.row_of(pg_temp.q_as(v_b, 'SELECT * FROM public.academy_catalog()'), 't-q');
  PERFORM pg_temp.chk('acheteur : accès à Q', (r->>'has_access')::bool, r::text);
  PERFORM pg_temp.chk('Q à 2 leçons : pas de lecteur direct, durée 30 min',
    r->>'video_url' IS NULL AND (r->>'lesson_count')::int = 2 AND r->>'duration_label' = '30 min', r::text);
  UPDATE public.student_access SET access_expires_at = now() - interval '1 minute' WHERE user_id = v_b AND course_id = c_q;
  r := pg_temp.row_of(pg_temp.q_as(v_b, 'SELECT * FROM public.academy_catalog()'), 't-q');
  PERFORM pg_temp.chk('acheteur : accès expiré refusé', NOT (r->>'has_access')::bool, r::text);
  UPDATE public.student_access SET access_expires_at = NULL WHERE user_id = v_b AND course_id = c_q;

  -- 5. Lecture directe des modules et leçons (RLS)
  j := pg_temp.q_as(v_m, format('SELECT id FROM public.module_contents WHERE id = %L', l_free));
  PERFORM pg_temp.chk('marchand lit la leçon gratuite', jsonb_array_length(j) = 1, j::text);
  j := pg_temp.q_as(v_m, format('SELECT id FROM public.module_contents WHERE id = %L', l_p));
  PERFORM pg_temp.chk('marchand ne lit pas la leçon payante', jsonb_array_length(j) = 0, j::text);
  j := pg_temp.q_as(v_p, format('SELECT id, content_url FROM public.module_contents WHERE id = %L', l_p));
  PERFORM pg_temp.chk('Premium lit la leçon payante incluse', jsonb_array_length(j) = 1, j::text);
  j := pg_temp.q_as(v_p, format('SELECT id FROM public.module_contents WHERE id = %L', l_q));
  PERFORM pg_temp.chk('Premium ne lit pas la leçon hors Pass', jsonb_array_length(j) = 0, j::text);
  j := pg_temp.q_as(v_b, format('SELECT id FROM public.module_contents WHERE id = %L', l_q));
  PERFORM pg_temp.chk('acheteur lit la leçon achetée', jsonb_array_length(j) = 1, j::text);
  j := pg_temp.q_as(v_m, format('SELECT id FROM public.course_modules WHERE course_id = %L', c_d));
  PERFORM pg_temp.chk('marchand ne lit pas les modules d''un brouillon', jsonb_array_length(j) = 0, j::text);
  j := pg_temp.q_as(v_m, format('SELECT id FROM public.course_modules WHERE course_id = %L', c_lms));
  PERFORM pg_temp.chk('LMS hors Académie inchangé : pas de lecture sans inscription', jsonb_array_length(j) = 0, j::text);
  j := pg_temp.q_as(v_m, 'SELECT id FROM public.courses WHERE academy_key LIKE ''vid-%'' AND academy_status = ''coming_soon''');
  PERFORM pg_temp.chk('bientôt : non lisible directement (seulement par le catalogue)', jsonb_array_length(j) = 0, j::text);

  -- 6. Progression
  s := pg_temp.do_as(v_m, format('SELECT public.academy_mark_lesson(%L, true)', l_free));
  PERFORM pg_temp.chk('marchand marque la leçon gratuite comme vue', s = 'ok', s);
  r := pg_temp.row_of(pg_temp.q_as(v_m, 'SELECT * FROM public.academy_catalog()'), 'vid-ecomfy-config-main');
  PERFORM pg_temp.chk('catalogue : tutoriel terminé', (r->>'completed')::bool, r::text);
  r := pg_temp.row_of(pg_temp.q_as(v_p, 'SELECT * FROM public.academy_catalog()'), 'vid-ecomfy-config-main');
  PERFORM pg_temp.chk('progression propre à chaque compte', NOT (r->>'completed')::bool, r::text);
  s := pg_temp.do_as(v_m, format('SELECT public.academy_mark_lesson(%L, false)', l_free));
  r := pg_temp.row_of(pg_temp.q_as(v_m, 'SELECT * FROM public.academy_catalog()'), 'vid-ecomfy-config-main');
  PERFORM pg_temp.chk('décocher : tutoriel non terminé', s = 'ok' AND NOT (r->>'completed')::bool, r::text);
  s := pg_temp.do_as(v_m, format('SELECT public.academy_mark_lesson(%L, true)', l_p));
  PERFORM pg_temp.chk('marchand ne marque pas une leçon payante', s = '42501', s);
  s := pg_temp.do_as(v_p, format('SELECT public.academy_mark_lesson(%L, true)', l_p));
  PERFORM pg_temp.chk('Premium marque la leçon payante incluse', s = 'ok', s);
  s := pg_temp.do_as(v_m, format('SELECT public.academy_mark_lesson(%L, true)', gen_random_uuid()));
  PERFORM pg_temp.chk('leçon inconnue refusée', s = 'P0002', s);
  s := pg_temp.do_as(v_m, (SELECT format('SELECT public.academy_mark_lesson(%L, true)', mc.id)
                             FROM public.module_contents mc JOIN public.course_modules m ON m.id = mc.module_id
                            WHERE m.course_id = c_lms LIMIT 1));
  PERFORM pg_temp.chk('leçon hors Académie refusée', s = 'P0002', s);

  -- 7. Anonyme
  PERFORM pg_temp.chk('anonyme : catalogue interdit', pg_temp.q_as(NULL, 'SELECT * FROM public.academy_catalog()') IS NULL);
  s := pg_temp.do_as(NULL, format('SELECT public.academy_mark_lesson(%L, true)', l_free));
  PERFORM pg_temp.chk('anonyme : progression interdite', s = '42501', s);

  -- 8. Fondateur
  r := pg_temp.row_of(pg_temp.q_as(v_f, 'SELECT * FROM public.academy_catalog()'), 't-q');
  PERFORM pg_temp.chk('fondateur : accès à toutes les formations publiées', (r->>'has_access')::bool, r::text);
  j := pg_temp.q_as(v_f, format('SELECT id FROM public.courses WHERE id = %L', c_d));
  PERFORM pg_temp.chk('fondateur : voit le brouillon', jsonb_array_length(j) = 1, j::text);

  -- 9. Statut, mise en avant, contraintes
  s := pg_temp.do_as(v_f, format('UPDATE public.courses SET academy_status = ''published'' WHERE id = %L', c_d));
  PERFORM pg_temp.chk('publier : is_published suit le statut',
    s = 'ok' AND (SELECT is_published FROM public.courses WHERE id = c_d), s);
  s := pg_temp.do_as(v_f, format('UPDATE public.courses SET academy_status = ''coming_soon'' WHERE id = %L', c_d));
  PERFORM pg_temp.chk('repasser en bientôt : dépublié', s = 'ok' AND NOT (SELECT is_published FROM public.courses WHERE id = c_d), s);
  s := pg_temp.do_as(v_f, format('UPDATE public.courses SET is_published = true WHERE id = %L', c_d));
  PERFORM pg_temp.chk('is_published forcé à la main : ignoré', NOT (SELECT is_published FROM public.courses WHERE id = c_d), s);
  s := pg_temp.do_as(v_f, format('UPDATE public.courses SET is_featured = true WHERE id = %L', c_p));
  PERFORM pg_temp.chk('deux mises en avant refusées', s = '23505', s);
  s := pg_temp.do_as(v_f, format('UPDATE public.courses SET action_label = ''Piège'', action_route = ''https://evil.example'' WHERE id = %L', c_p));
  PERFORM pg_temp.chk('bouton vers un site externe refusé', s = '23514', s);
  s := pg_temp.do_as(v_f, format('UPDATE public.courses SET action_label = ''Seul'' WHERE id = %L', c_p));
  PERFORM pg_temp.chk('libellé sans page refusé', s = '23514', s);
  s := pg_temp.do_as(v_f, format('UPDATE public.courses SET key_points = ARRAY[''1'',''2'',''3'',''4'',''5'',''6'',''7''] WHERE id = %L', c_p));
  PERFORM pg_temp.chk('plus de 6 points clés refusés', s = '23514', s);
  s := pg_temp.do_as(v_f, format('UPDATE public.courses SET academy_category = NULL WHERE id = %L', c_p));
  PERFORM pg_temp.chk('contenu d''Académie sans catégorie refusé', s = '23514', s);
  s := pg_temp.do_as(v_m, format('UPDATE public.courses SET is_featured = false WHERE academy_key = %L', 'vid-ecomfy-config-main'));
  PERFORM pg_temp.chk('marchand ne change pas la mise en avant',
    (SELECT is_featured FROM public.courses WHERE academy_key = 'vid-ecomfy-config-main'), s);

  -- 11. Pagination, filtre, recherche (9 + P + Q + D repassé en « bientôt » au §9 = 12 lignes)
  j := pg_temp.q_as(v_m, 'SELECT * FROM public.academy_catalog(NULL, NULL, 9, 0)');
  PERFORM pg_temp.chk('page 1 : 9 lignes, total 12',
    jsonb_array_length(j) = 9 AND (j->0->>'total_count')::int = 12, jsonb_array_length(j)::text || ' / ' || (j->0->>'total_count'));
  j := pg_temp.q_as(v_m, 'SELECT * FROM public.academy_catalog(NULL, NULL, 9, 9)');
  PERFORM pg_temp.chk('page 2 : 3 lignes, la suite de l''ordre', jsonb_array_length(j) = 3 AND j->0->>'academy_key' = 't-p', j::text);
  j := pg_temp.q_as(v_m, 'SELECT * FROM public.academy_catalog(''facebook'', NULL, 9, 0)');
  PERFORM pg_temp.chk('filtre catégorie avant pagination (3 FB + P)', (j->0->>'total_count')::int = 4, j->0->>'total_count');
  j := pg_temp.q_as(v_m, 'SELECT * FROM public.academy_catalog(NULL, ''whatsapp'', 9, 0)');
  PERFORM pg_temp.chk('recherche titre/description/mots-clés, insensible à la casse', (j->0->>'total_count')::int >= 1
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j) e WHERE strpos(lower(e::text), 'whatsapp') = 0), j::text);
  j := pg_temp.q_as(v_m, 'SELECT * FROM public.academy_catalog(NULL, ''%'', 9, 0)');
  PERFORM pg_temp.chk('joker % pris comme texte', jsonb_array_length(j) = 0, jsonb_array_length(j)::text);
  j := pg_temp.q_as(v_m, 'SELECT * FROM public.academy_catalog(NULL, NULL, 100000, -5)');
  PERFORM pg_temp.chk('bornes de pagination absurdes neutralisées', jsonb_array_length(j) = 12, jsonb_array_length(j)::text);

  -- 12. Synthèse (bandeau, bloc recommandé)
  r := (pg_temp.q_as(v_m, 'SELECT public.academy_overview() AS o'))->0->'o';
  PERFORM pg_temp.chk('synthèse : 12 listés, 4 publiés, 2 ouverts au marchand',
    (r->>'listed')::int = 12 AND (r->>'published')::int = 4 AND (r->>'open')::int = 2, r::text);
  PERFORM pg_temp.chk('synthèse : contenu recommandé', r->'featured'->>'academy_key' = 'vid-ecomfy-config-main', (r->'featured')::text);
  PERFORM pg_temp.chk('anonyme : synthèse interdite', pg_temp.q_as(NULL, 'SELECT public.academy_overview()') IS NULL);

  -- 13. Ordre d'affichage
  s := pg_temp.do_as(v_m, format('SELECT public.academy_move(%L, -1)', c_q));
  PERFORM pg_temp.chk('marchand ne réordonne pas', s = '42501', s);
  s := pg_temp.do_as(v_f, format('SELECT public.academy_move(%L, -1)', c_q));
  j := pg_temp.q_as(v_f, 'SELECT academy_key FROM public.courses WHERE is_academy ORDER BY sort_order, created_at, id');
  PERFORM pg_temp.chk('monter Q : passe devant P', s = 'ok'
    AND (SELECT ord FROM jsonb_array_elements(j) WITH ORDINALITY x(e, ord) WHERE e->>'academy_key' = 't-q')
      < (SELECT ord FROM jsonb_array_elements(j) WITH ORDINALITY x(e, ord) WHERE e->>'academy_key' = 't-p'), j::text);
  PERFORM pg_temp.chk('renumérotation 10, 20, 30…',
    (SELECT bool_and(sort_order % 10 = 0) AND count(DISTINCT sort_order) = count(*) FROM public.courses WHERE is_academy));
  s := pg_temp.do_as(v_f, (SELECT format('SELECT public.academy_move(%L, -1)', id) FROM public.courses
                            WHERE is_academy ORDER BY sort_order LIMIT 1));
  PERFORM pg_temp.chk('monter le premier : sans effet ni erreur', s = 'ok', s);

  -- 10. Suppression
  s := pg_temp.do_as(v_f, format('DELETE FROM public.courses WHERE id = %L', c_q));
  PERFORM pg_temp.chk('suppression refusée : élèves inscrits', s = 'P0001' AND EXISTS (SELECT 1 FROM public.courses WHERE id = c_q), s);
  s := pg_temp.do_as(v_f, format('DELETE FROM public.courses WHERE id = %L', c_d));
  PERFORM pg_temp.chk('suppression d''un brouillon sans élève', s = 'ok' AND NOT EXISTS (SELECT 1 FROM public.courses WHERE id = c_d), s);
  s := pg_temp.do_as(v_m, format('DELETE FROM public.courses WHERE id = %L', c_p));
  PERFORM pg_temp.chk('marchand ne supprime rien', EXISTS (SELECT 1 FROM public.courses WHERE id = c_p), s);
END $$;

DO $$
DECLARE rep text; fails int;
BEGIN
  SELECT count(*) INTO fails FROM _t WHERE NOT ok;
  SELECT string_agg(format('%s %s%s', CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END, label, CASE WHEN ok THEN '' ELSE ' :: ' || detail END), E'\n' ORDER BY n) INTO rep FROM _t;
  RAISE EXCEPTION E'\n%\n(% échecs, % contrôles)', rep, fails, (SELECT count(*) FROM _t);
END $$;
