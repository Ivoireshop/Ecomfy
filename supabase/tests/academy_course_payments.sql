-- Test de 20261210120000_academy_course_payments.sql (vente en ligne, accès après paiement, paiement manuel, droits).
-- Base JETABLE uniquement (scripts/replay-migrations.sh --keep, conteneur "ecomfy-replay", toutes migrations rejouées).
-- Lancer : docker cp supabase/tests/academy_course_payments.sql ecomfy-replay:/t.sql
--          docker exec ecomfy-replay psql -U postgres -h localhost -d postgres -1 -v ON_ERROR_STOP=1 -f /t.sql
-- Attendu : « (0 échecs) » ; tout est annulé par le RAISE EXCEPTION final.

CREATE TEMP TABLE _t (n serial, label text, ok boolean, detail text);
GRANT ALL ON _t TO PUBLIC;
GRANT USAGE ON SEQUENCE _t_n_seq TO PUBLIC;
CREATE FUNCTION pg_temp.chk(l text, c boolean, d text DEFAULT '') RETURNS void LANGUAGE sql AS
$$ INSERT INTO _t(label, ok, detail) VALUES (l, COALESCE(c, false), d) $$;

-- Exécute une instruction sous un compte (NULL = visiteur) ; renvoie 'ok' ou le code d'erreur.
CREATE FUNCTION pg_temp.do_as(p_uid uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE res text := 'ok';
BEGIN
  PERFORM set_config('request.jwt.claim.sub', COALESCE(p_uid::text, ''), true);
  PERFORM set_config('request.jwt.claim.role', CASE WHEN p_uid IS NULL THEN 'anon' ELSE 'authenticated' END, true);
  IF p_uid IS NULL THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN others THEN res := SQLSTATE;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN res;
END $$;

-- Valeur jsonb d'une expression évaluée sous un compte.
CREATE FUNCTION pg_temp.val_as(p_uid uuid, p_sql text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE j jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', COALESCE(p_uid::text, ''), true);
  PERFORM set_config('request.jwt.claim.role', CASE WHEN p_uid IS NULL THEN 'anon' ELSE 'authenticated' END, true);
  IF p_uid IS NULL THEN SET LOCAL ROLE anon; ELSE SET LOCAL ROLE authenticated; END IF;
  BEGIN
    EXECUTE 'SELECT to_jsonb((' || p_sql || '))' INTO j;
  EXCEPTION WHEN others THEN j := jsonb_build_object('error', SQLSTATE);
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  RETURN j;
END $$;

DO $$
DECLARE
  v_f uuid := gen_random_uuid();   -- fondateur
  v_co uuid := gen_random_uuid();  -- co-fondateur
  v_b uuid := gen_random_uuid();   -- acheteur
  v_s uuid := gen_random_uuid();   -- élève payé hors plateforme (compte existant, e-mail en majuscules côté saisie)
  v_x uuid := gen_random_uuid();   -- compte quelconque
  v_o uuid := gen_random_uuid();   -- ancien formateur (ni fondateur ni co-fondateur)
  c_a uuid; c_eur uuid; c_free uuid; c_small uuid; c_old uuid; c_draft uuid;
  p1 uuid; p2 uuid; j jsonb; s text; e1 uuid; n int;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_f, 'f@l5.test'), (v_co, 'co@l5.test'), (v_b, 'b@l5.test'), (v_s, 's@l5.test'), (v_x, 'x@l5.test'), (v_o, 'o@l5.test');
  INSERT INTO public.user_roles (user_id, role) VALUES (v_f, 'founder'), (v_co, 'co_founder');

  INSERT INTO public.courses (title, user_id, price, currency, is_academy, academy_category, academy_status, included_in_premium)
  VALUES ('Payante', v_f, 25000, 'XOF', true, 'ecomfy', 'published', true) RETURNING id INTO c_a;
  INSERT INTO public.courses (title, user_id, price, currency, is_academy, academy_category, academy_status)
  VALUES ('Euros', v_f, 40, 'EUR', true, 'ecomfy', 'published') RETURNING id INTO c_eur;
  INSERT INTO public.courses (title, user_id, price, currency, is_academy, academy_category, academy_status)
  VALUES ('Gratuite', v_f, 0, 'XOF', true, 'ecomfy', 'published') RETURNING id INTO c_free;
  INSERT INTO public.courses (title, user_id, price, currency, is_academy, academy_category, academy_status)
  VALUES ('Trop petite', v_f, 100, 'XOF', true, 'ecomfy', 'published') RETURNING id INTO c_small;
  INSERT INTO public.courses (title, user_id, price, currency, is_published) VALUES ('Ancienne', v_o, 5000, 'XOF', true) RETURNING id INTO c_old;
  INSERT INTO public.courses (title, user_id, price, currency, is_academy, academy_category, academy_status)
  VALUES ('Brouillon', v_f, 25000, 'XOF', true, 'ecomfy', 'draft') RETURNING id INTO c_draft;

  -- 1. Ce qui se vend
  j := pg_temp.val_as(v_b, format('public.course_checkout_info(%L)', c_a));
  PERFORM pg_temp.chk('formation payante vendue en ligne', (j->>'online')::boolean AND (j->>'price')::int = 25000, j::text);
  j := pg_temp.val_as(NULL, format('public.course_checkout_info(%L)', c_a));
  PERFORM pg_temp.chk('visiteur : prix visible', (j->>'online')::boolean, j::text);
  PERFORM pg_temp.chk('devise EUR refusée', pg_temp.val_as(v_b, format('public.course_checkout_info(%L)', c_eur))->>'reason' = 'currency');
  PERFORM pg_temp.chk('gratuite', pg_temp.val_as(NULL, format('public.course_checkout_info(%L)', c_free))->>'reason' = 'free');
  PERFORM pg_temp.chk('montant minimal', pg_temp.val_as(v_b, format('public.course_checkout_info(%L)', c_small))->>'reason' = 'min_amount');
  PERFORM pg_temp.chk('ancienne formation d''un tiers non vendue par la plateforme',
    pg_temp.val_as(v_b, format('public.course_checkout_info(%L)', c_old))->>'reason' = 'not_platform');
  PERFORM pg_temp.chk('brouillon introuvable', pg_temp.val_as(v_b, format('public.course_checkout_info(%L)', c_draft))->>'reason' = 'not_found');

  -- 2. Inscriptions publiques : en attente seulement
  s := pg_temp.do_as(NULL, format($q$INSERT INTO public.enrollments (course_id, student_name, student_email, payment_status) VALUES (%L, 'A', 'anon@l5.test', 'paid')$q$, c_a));
  PERFORM pg_temp.chk('visiteur : inscription « payée » refusée', s = '42501', s);
  s := pg_temp.do_as(v_x, format($q$INSERT INTO public.enrollments (course_id, student_name, student_email, payment_status, validated_at) VALUES (%L, 'X', 'x@l5.test', 'pending', now())$q$, c_a));
  PERFORM pg_temp.chk('compte : validation forgée refusée', s = '42501', s);
  s := pg_temp.do_as(NULL, format($q$INSERT INTO public.enrollments (course_id, student_name, student_email, payment_status) VALUES (%L, 'A', 'anon@l5.test', 'pending')$q$, c_a));
  PERFORM pg_temp.chk('visiteur : demande en attente acceptée', s = 'ok', s);

  -- 3. Paiement en ligne
  INSERT INTO public.payments (user_id, amount, currency, payment_method, transaction_id, status, metadata)
  VALUES (v_b, 25000, 'XOF', 'geniuspay', 'l5-ref-1', 'pending',
          jsonb_build_object('payment_type', 'course_purchase', 'course_id', c_a)) RETURNING id INTO p1;
  PERFORM pg_temp.chk('paiement non confirmé : rien', (public.apply_course_purchase(p1)->>'success')::boolean IS FALSE);
  UPDATE public.payments SET status = 'completed' WHERE id = p1;
  s := pg_temp.do_as(v_b, format('SELECT public.apply_course_purchase(%L)', p1));
  PERFORM pg_temp.chk('application réservée au serveur', s = '42501', s);
  j := public.apply_course_purchase(p1);
  e1 := (j->>'enrollment_id')::uuid;
  PERFORM pg_temp.chk('accès ouvert', (j->>'success')::boolean
    AND EXISTS (SELECT 1 FROM public.student_access WHERE user_id = v_b AND course_id = c_a AND is_active AND enrollment_id = e1), j::text);
  PERFORM pg_temp.chk('inscription payée avec montant et référence', EXISTS (SELECT 1 FROM public.enrollments
    WHERE id = e1 AND payment_status = 'paid' AND amount_paid = 25000 AND payment_method = 'ecomfy_pay' AND transaction_reference = 'l5-ref-1'));
  PERFORM pg_temp.chk('acheteur : accès Académie', pg_temp.val_as(v_b, format('public.academy_has_access(%L)', c_a)) = 'true'::jsonb);
  PERFORM pg_temp.chk('plus d''achat quand on a l''accès',
    pg_temp.val_as(v_b, format('public.course_checkout_info(%L)', c_a))->>'reason' = 'already_access');
  PERFORM pg_temp.chk('p_user_id ignoré hors serveur',
    pg_temp.val_as(v_x, format('public.course_checkout_info(%L, %L)', c_a, v_b))->>'reason' IS NULL);

  UPDATE public.student_access SET is_active = false WHERE user_id = v_b AND course_id = c_a;
  j := public.apply_course_purchase(p1);
  PERFORM pg_temp.chk('rejeu : un accès coupé ne revient pas', (j->>'already_applied')::boolean
    AND NOT (SELECT is_active FROM public.student_access WHERE user_id = v_b AND course_id = c_a), j::text);
  SELECT count(*) INTO n FROM public.enrollments WHERE transaction_reference = 'l5-ref-1';
  PERFORM pg_temp.chk('rejeu : une seule inscription', n = 1, n::text);

  UPDATE public.student_access SET is_active = true WHERE user_id = v_b AND course_id = c_a;
  PERFORM public.reverse_course_purchase(p1);
  PERFORM pg_temp.chk('remboursement : accès coupé',
    NOT (SELECT is_active FROM public.student_access WHERE user_id = v_b AND course_id = c_a)
    AND (SELECT payment_status FROM public.enrollments WHERE id = e1) = 'revoked');

  -- Une demande en attente du même compte est reprise, pas doublée.
  INSERT INTO public.enrollments (course_id, student_name, student_email, payment_status) VALUES (c_a, 'X', 'X@l5.test', 'pending');
  INSERT INTO public.payments (user_id, amount, currency, payment_method, transaction_id, status, metadata)
  VALUES (v_x, 25000, 'XOF', 'geniuspay', 'l5-ref-2', 'completed',
          jsonb_build_object('payment_type', 'course_purchase', 'course_id', c_a)) RETURNING id INTO p2;
  j := public.apply_course_purchase(p2);
  SELECT count(*) INTO n FROM public.enrollments WHERE course_id = c_a AND lower(student_email) = 'x@l5.test';
  PERFORM pg_temp.chk('demande en attente reprise', (j->>'success')::boolean AND n = 1, j::text || ' ' || n);

  -- 4. Paiement manuel
  s := pg_temp.do_as(v_x, format($q$SELECT public.record_manual_course_payment(%L, 'S', 's@l5.test', 25000, 'Wave')$q$, c_a));
  PERFORM pg_temp.chk('manuel : refusé à un compte quelconque', s = '42501', s);
  s := pg_temp.do_as(NULL, format($q$SELECT public.record_manual_course_payment(%L, 'S', 's@l5.test', 25000, 'Wave')$q$, c_a));
  PERFORM pg_temp.chk('manuel : refusé au visiteur', s = '42501', s);
  s := pg_temp.do_as(v_f, format($q$SELECT public.record_manual_course_payment(%L, 'S', 'pas-un-email', 25000, 'Wave')$q$, c_a));
  PERFORM pg_temp.chk('manuel : e-mail invalide', s = '22023', s);
  s := pg_temp.do_as(v_f, format($q$SELECT public.record_manual_course_payment(%L, 'S', 's@l5.test', -1, 'Wave')$q$, c_a));
  PERFORM pg_temp.chk('manuel : montant négatif', s = '22023', s);
  s := pg_temp.do_as(v_f, format($q$SELECT public.record_manual_course_payment(%L, 'S', 's@l5.test', 10, 'ecomfy_pay')$q$, c_a));
  PERFORM pg_temp.chk('manuel : ne peut pas se faire passer pour Ecomfy Pay', s = '22023', s);

  j := pg_temp.val_as(v_co, format($q$public.record_manual_course_payment(%L, 'S', 'S@L5.test', 20000, 'Wave', ' W-1 ')$q$, c_a));
  PERFORM pg_temp.chk('manuel : co-fondateur, compte existant', (j->>'has_account')::boolean, j::text);
  PERFORM pg_temp.chk('manuel : détails enregistrés', EXISTS (SELECT 1 FROM public.enrollments
    WHERE id = (j->>'enrollment_id')::uuid AND payment_status = 'paid' AND amount_paid = 20000 AND payment_method = 'Wave'
      AND transaction_reference = 'W-1' AND validated_by = v_co AND student_email = 's@l5.test'));
  PERFORM pg_temp.chk('manuel : accès ouvert', EXISTS (SELECT 1 FROM public.student_access WHERE user_id = v_s AND course_id = c_a AND is_active));
  s := pg_temp.do_as(v_f, format($q$SELECT public.record_manual_course_payment(%L, 'S', 's@l5.test', 1000, 'Wave')$q$, c_a));
  PERFORM pg_temp.chk('manuel : doublon refusé', s = 'P0001', s);

  j := pg_temp.val_as(v_f, format($q$public.record_manual_course_payment(%L, 'Nouveau', 'new@l5.test', 0, 'Offert')$q$, c_a));
  PERFORM pg_temp.chk('manuel : sans compte, inscription créée', (j->>'has_account')::boolean IS FALSE, j::text);

  -- Demande en attente sans compte puis paiement : la mise à jour ne doit pas buter sur le trigger d'accès.
  j := pg_temp.val_as(v_f, format($q$public.record_manual_course_payment(%L, 'Anonyme', 'anon@l5.test', 25000, 'Espèces')$q$, c_a));
  PERFORM pg_temp.chk('manuel : demande en attente sans compte validée', j ? 'enrollment_id', j::text);
  SELECT count(*) INTO n FROM public.enrollments WHERE course_id = c_a AND student_email = 'anon@l5.test';
  PERFORM pg_temp.chk('manuel : pas de doublon', n = 1, n::text);

  -- Hors saisie manuelle, valider sans compte échoue toujours (message de manage-student-access).
  INSERT INTO public.enrollments (course_id, student_name, student_email, payment_status) VALUES (c_a, 'Z', 'z@l5.test', 'pending');
  s := pg_temp.do_as(v_f, $q$UPDATE public.enrollments SET payment_status = 'paid' WHERE student_email = 'z@l5.test'$q$);
  PERFORM pg_temp.chk('validation sans compte : 23502 conservé', s = '23502', s);

  -- 5. Visibilité des élèves
  PERFORM pg_temp.chk('co-fondateur voit les élèves du fondateur',
    (pg_temp.val_as(v_co, format('(SELECT count(*) FROM public.enrollments WHERE course_id = %L)', c_a)))::text::int >= 4);
  PERFORM pg_temp.chk('un compte ne voit que ses inscriptions',
    (pg_temp.val_as(v_x, format($q$(SELECT count(*) FROM public.enrollments WHERE course_id = %L AND lower(student_email) <> 'x@l5.test')$q$, c_a)))::text = '0');
END $$;

DO $$
DECLARE r record; v_total int; v_fail int;
BEGIN
  FOR r IN SELECT * FROM _t ORDER BY n LOOP
    RAISE NOTICE '% % %', CASE WHEN r.ok THEN 'OK ' ELSE 'KO ' END, r.label, CASE WHEN r.ok THEN '' ELSE r.detail END;
  END LOOP;
  SELECT count(*), count(*) FILTER (WHERE NOT ok) INTO v_total, v_fail FROM _t;
  RAISE EXCEPTION '% tests (% échecs) : annulation volontaire', v_total, v_fail;
END $$;
