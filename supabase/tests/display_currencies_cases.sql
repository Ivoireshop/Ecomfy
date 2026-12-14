-- Devises d'affichage et verrou XOF des retraits. À lancer sur la base jetable de scripts/replay-migrations.sh --keep.
-- Tout est annulé à la fin. Chaque contrôle en échec lève une exception.
BEGIN;
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000f1', 'fondateur@test.local'),
  ('00000000-0000-0000-0000-0000000000a1', 'marchand@test.local');
INSERT INTO public.user_roles (user_id, role) VALUES ('00000000-0000-0000-0000-0000000000f1', 'founder');

CREATE FUNCTION pg_temp.expect_refused(q text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  BEGIN
    EXECUTE q;
    GET DIAGNOSTICS n = ROW_COUNT;
  EXCEPTION WHEN insufficient_privilege OR check_violation THEN RETURN;
  END;
  IF n > 0 THEN RAISE EXCEPTION 'ECHEC : accepté alors que refus attendu : %', q; END IF;
END $$;

-- Visiteur : lit l'interrupteur (coupé) et les seules devises actives, n'écrit rien.
SET LOCAL ROLE anon;
DO $$ BEGIN
  IF (SELECT enabled FROM public.currency_settings) THEN RAISE EXCEPTION 'ECHEC : activée par défaut'; END IF;
  IF (SELECT string_agg(code, ',') FROM public.display_currencies) IS DISTINCT FROM 'EUR' THEN RAISE EXCEPTION 'ECHEC : devises visibles'; END IF;
END $$;
SELECT pg_temp.expect_refused('UPDATE public.currency_settings SET enabled = true');
SELECT pg_temp.expect_refused('UPDATE public.display_currencies SET is_active = false');
SELECT pg_temp.expect_refused('INSERT INTO public.display_currencies (code, label) VALUES (''GBP'', ''Livre'')');
RESET ROLE;

-- Marchand connecté : n'écrit rien.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true),
       set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', true);
SELECT pg_temp.expect_refused('UPDATE public.currency_settings SET enabled = true');
SELECT pg_temp.expect_refused('UPDATE public.display_currencies SET is_active = false');
SELECT pg_temp.expect_refused('INSERT INTO public.display_currencies (code, label) VALUES (''GBP'', ''Livre'')');
SELECT pg_temp.expect_refused('DELETE FROM public.display_currencies');

-- Fondateur : active, saisit un taux ; les contraintes tiennent.
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}', true),
       set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true);
SELECT pg_temp.expect_refused('UPDATE public.display_currencies SET is_active = true WHERE code = ''USD''');
SELECT pg_temp.expect_refused('UPDATE public.display_currencies SET xof_per_unit = 600 WHERE code = ''EUR''');
SELECT pg_temp.expect_refused('UPDATE public.display_currencies SET xof_per_unit = -1 WHERE code = ''USD''');
SELECT pg_temp.expect_refused('INSERT INTO public.display_currencies (code, label) VALUES (''XOF'', ''Franc'')');
UPDATE public.currency_settings SET enabled = true;
UPDATE public.display_currencies SET xof_per_unit = 603.5, is_active = true WHERE code = 'USD';
INSERT INTO public.display_currencies (code, label) VALUES ('GBP', 'Livre sterling');
DO $$ BEGIN
  IF NOT (SELECT enabled FROM public.currency_settings) THEN RAISE EXCEPTION 'ECHEC : activation fondateur'; END IF;
  IF (SELECT updated_by FROM public.display_currencies WHERE code = 'USD') IS DISTINCT FROM '00000000-0000-0000-0000-0000000000f1'::uuid
    THEN RAISE EXCEPTION 'ECHEC : auteur non enregistré'; END IF;
  IF (SELECT count(*) FROM public.display_currencies) <> 3 THEN RAISE EXCEPTION 'ECHEC : le fondateur ne voit pas les devises masquées'; END IF;
END $$;
RESET ROLE;

-- Retraits : seule la devise XOF s'enregistre, même en écriture directe par le service.
SELECT pg_temp.expect_refused($q$INSERT INTO public.withdrawal_requests (withdrawal_reference, merchant_id, wallet_id, amount, currency, payout_method)
  SELECT 'T-EUR', '00000000-0000-0000-0000-0000000000a1', gen_random_uuid(), 1000, 'EUR', 'mobile_money'$q$);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'withdrawal_requests_currency_xof') THEN RAISE EXCEPTION 'ECHEC : contrainte absente'; END IF;
END $$;
SELECT 'DEVISES : TOUS LES CONTROLES PASSENT' AS resultat;
ROLLBACK;
