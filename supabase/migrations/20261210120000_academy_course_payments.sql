-- Académie, lot 5 : achat d'une formation par Ecomfy Pay et paiement manuel saisi par le fondateur.
-- Plan : docs/PLAN-ACADEMIE-UNIFIEE-2026-12.md   Suppose 20261210110000_academy_unified_model.sql.
--
--   * Vendues par la plateforme : formations d'Académie ou dont l'auteur est fondateur / co-fondateur. Les autres
--     formations (ancien système) gardent leur formulaire avec preuve de paiement.
--   * course_checkout_info()        : ce que la page d'achat et process-payment ont le droit de vendre, et à quel prix.
--   * apply_course_purchase()       : ouvre l'accès après un paiement confirmé (serveur seul, une seule fois).
--   * reverse_course_purchase()     : coupe l'accès après un remboursement.
--   * record_manual_course_payment(): le fondateur enregistre un règlement reçu hors plateforme.
--   * Correctif : un visiteur pouvait créer une inscription déjà « payée ». Désormais « en attente » seulement.
-- Idempotente.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Droits sur les inscriptions
-- ---------------------------------------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Anyone can create enrollments for published courses" ON public.enrollments;
CREATE POLICY "Anyone can create enrollments for published courses"
  ON public.enrollments FOR INSERT
  WITH CHECK (
    payment_status = 'pending' AND validated_at IS NULL AND validated_by IS NULL
    AND EXISTS (SELECT 1 FROM public.courses c WHERE c.id = enrollments.course_id AND c.is_published = true)
  );

-- Fondateur et co-fondateur voient et gèrent les élèves de toutes les formations (avant : le seul propriétaire).
DROP POLICY IF EXISTS "Course admins manage enrollments" ON public.enrollments;
CREATE POLICY "Course admins manage enrollments"
  ON public.enrollments FOR ALL TO authenticated
  USING (public.can_manage_course(course_id, auth.uid()))
  WITH CHECK (public.can_manage_course(course_id, auth.uid()));

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Trigger d'accès : e-mail sans tenir compte de la casse
-- ---------------------------------------------------------------------------------------------------------------
-- Sans compte, l'insertion échoue toujours (23502, message traduit par manage-student-access), sauf pendant la saisie
-- d'un paiement manuel : le compte est créé juste après par create-student-account.
CREATE OR REPLACE FUNCTION public.grant_student_access()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user uuid;
BEGIN
  IF NEW.payment_status = 'paid' AND (OLD.payment_status IS NULL OR OLD.payment_status <> 'paid') THEN
    SELECT id INTO v_user FROM auth.users WHERE lower(email) = lower(btrim(NEW.student_email)) LIMIT 1;
    IF v_user IS NULL AND current_setting('app.manual_course_payment', true) = 'on' THEN
      RETURN NEW;
    END IF;
    INSERT INTO public.student_access (enrollment_id, user_id, course_id, is_active)
    VALUES (NEW.id, v_user, NEW.course_id, true)
    ON CONFLICT (user_id, course_id)
    DO UPDATE SET is_active = true, access_granted_at = now();
  END IF;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Ce qui se vend en ligne
-- ---------------------------------------------------------------------------------------------------------------
-- reason : not_found | already_access | free | not_platform | currency | min_amount | null (achat possible).
CREATE OR REPLACE FUNCTION public.course_checkout_info(p_course_id uuid, p_user_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  -- Le compte interrogé est toujours celui du jeton ; p_user_id ne sert qu'au serveur (process-payment).
  v_uid uuid := CASE WHEN COALESCE(auth.role(), '') = 'service_role' THEN p_user_id ELSE auth.uid() END;
  c public.courses%ROWTYPE;
  v_access boolean := false;
  v_reason text;
BEGIN
  SELECT * INTO c FROM public.courses WHERE id = p_course_id;
  IF NOT FOUND OR NOT COALESCE(c.is_published, false) THEN
    RETURN jsonb_build_object('online', false, 'reason', 'not_found');
  END IF;

  IF v_uid IS NOT NULL THEN
    v_access := (c.is_academy AND public.academy_has_access(c.id, v_uid))
      OR EXISTS (SELECT 1 FROM public.student_access sa
                  WHERE sa.course_id = c.id AND sa.user_id = v_uid AND sa.is_active
                    AND (sa.access_expires_at IS NULL OR sa.access_expires_at > now()));
  END IF;

  v_reason := CASE
    WHEN v_access THEN 'already_access'
    WHEN COALESCE(c.price, 0) <= 0 THEN 'free'
    WHEN NOT (c.is_academy OR public.is_course_admin(c.user_id)) THEN 'not_platform'
    WHEN upper(COALESCE(c.currency, 'XOF')) <> 'XOF' THEN 'currency'
    -- Montant minimal accepté par la passerelle.
    WHEN round(c.price) < 200 THEN 'min_amount'
  END;

  RETURN jsonb_build_object(
    'online', v_reason IS NULL,
    'reason', v_reason,
    'title', c.title,
    'price', round(COALESCE(c.price, 0))::int,
    'currency', upper(COALESCE(c.currency, 'XOF'))
  );
END;
$$;

REVOKE ALL ON FUNCTION public.course_checkout_info(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.course_checkout_info(uuid, uuid) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Paiement en ligne confirmé
-- ---------------------------------------------------------------------------------------------------------------
-- Appelée par le webhook, verify-payment et la réconciliation. payments.metadata.course_applied_at garantit une seule
-- application : un accès coupé ou un élève supprimé ensuite ne revient pas au rejeu.
CREATE OR REPLACE FUNCTION public.apply_course_purchase(p_payment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  p public.payments%ROWTYPE;
  c public.courses%ROWTYPE;
  v_course uuid;
  v_email text;
  v_name text;
  v_enrollment uuid;
BEGIN
  SELECT * INTO p FROM public.payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND OR p.status <> 'completed' OR COALESCE(p.metadata->>'payment_type', '') <> 'course_purchase' THEN
    RETURN jsonb_build_object('success', false, 'error', 'Paiement de formation introuvable ou non confirmé');
  END IF;

  v_course := NULLIF(p.metadata->>'course_id', '')::uuid;
  IF p.metadata ? 'course_applied_at' THEN
    RETURN jsonb_build_object('success', true, 'already_applied', true, 'course_id', v_course);
  END IF;

  SELECT * INTO c FROM public.courses WHERE id = v_course;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Formation introuvable');
  END IF;

  SELECT lower(u.email) INTO v_email FROM auth.users u WHERE u.id = p.user_id;
  SELECT NULLIF(btrim(pr.full_name), ''), COALESCE(v_email, lower(NULLIF(btrim(pr.email), '')))
    INTO v_name, v_email
    FROM public.profiles pr WHERE pr.id = p.user_id;
  -- Compte créé par téléphone : pas d'e-mail, l'accès reste rattaché au compte (user_id).
  v_email := COALESCE(v_email, p.user_id::text || '@sans-email.invalid');
  v_name := COALESCE(v_name, v_email);

  -- Une demande en attente (ou coupée) du même compte est reprise plutôt que doublée.
  SELECT e.id INTO v_enrollment FROM public.enrollments e
   WHERE e.course_id = c.id AND lower(e.student_email) = v_email AND e.payment_status <> 'paid'
     AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p.user_id AND lower(u.email) = lower(e.student_email))
   ORDER BY e.created_at DESC LIMIT 1;

  IF v_enrollment IS NULL THEN
    INSERT INTO public.enrollments (course_id, showcase_site_id, student_name, student_email, payment_status,
                                    payment_method, amount_paid, transaction_reference, validated_at)
    VALUES (c.id, c.showcase_site_id, v_name, v_email, 'paid', 'ecomfy_pay', p.amount, p.transaction_id, now())
    RETURNING id INTO v_enrollment;
  ELSE
    UPDATE public.enrollments
       SET payment_status = 'paid', payment_method = 'ecomfy_pay', amount_paid = p.amount,
           transaction_reference = p.transaction_id, validated_at = now(), validated_by = NULL
     WHERE id = v_enrollment;
  END IF;

  INSERT INTO public.student_access (enrollment_id, user_id, course_id, is_active, access_expires_at)
  VALUES (v_enrollment, p.user_id, c.id, true, NULL)
  ON CONFLICT (user_id, course_id) DO UPDATE
     SET enrollment_id = EXCLUDED.enrollment_id, is_active = true, access_expires_at = NULL, access_granted_at = now();

  UPDATE public.payments
     SET metadata = metadata || jsonb_build_object('course_applied_at', now(), 'enrollment_id', v_enrollment)
   WHERE id = p.id;

  RETURN jsonb_build_object('success', true, 'course_id', c.id, 'enrollment_id', v_enrollment);
END;
$$;

REVOKE ALL ON FUNCTION public.apply_course_purchase(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_course_purchase(uuid) TO service_role;

-- Remboursement : coupe l'accès ouvert par ce paiement, et lui seul. Sans effet pour tout autre type de paiement.
CREATE OR REPLACE FUNCTION public.reverse_course_purchase(p_payment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_enrollment uuid;
BEGIN
  SELECT NULLIF(metadata->>'enrollment_id', '')::uuid INTO v_enrollment
    FROM public.payments WHERE id = p_payment_id AND metadata->>'payment_type' = 'course_purchase';
  IF v_enrollment IS NULL THEN
    RETURN jsonb_build_object('success', true, 'reversed', false);
  END IF;
  UPDATE public.enrollments SET payment_status = 'revoked', validated_at = NULL WHERE id = v_enrollment;
  UPDATE public.student_access SET is_active = false WHERE enrollment_id = v_enrollment;
  RETURN jsonb_build_object('success', true, 'reversed', true);
END;
$$;

REVOKE ALL ON FUNCTION public.reverse_course_purchase(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_course_purchase(uuid) TO service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 5. Paiement manuel
-- ---------------------------------------------------------------------------------------------------------------
-- Montant dans la devise de la formation ; 0 = accès offert. has_account indique si l'accès est déjà ouvert ; dans tous
-- les cas l'écran appelle ensuite create-student-account (création du compte au besoin, accès, e-mail).
CREATE OR REPLACE FUNCTION public.record_manual_course_payment(
  p_course_id uuid,
  p_student_name text,
  p_student_email text,
  p_amount numeric,
  p_method text,
  p_reference text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  c public.courses%ROWTYPE;
  v_name text := btrim(COALESCE(p_student_name, ''));
  v_email text := lower(btrim(COALESCE(p_student_email, '')));
  v_method text := btrim(COALESCE(p_method, ''));
  v_enrollment uuid;
  v_student uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.can_manage_course(p_course_id, v_uid) THEN
    RAISE EXCEPTION 'Vous ne pouvez pas gérer cette formation' USING ERRCODE = '42501';
  END IF;
  IF v_name = '' OR length(v_name) > 120 THEN
    RAISE EXCEPTION 'Nom de l''élève obligatoire' USING ERRCODE = '22023';
  END IF;
  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR length(v_email) > 255 THEN
    RAISE EXCEPTION 'Adresse e-mail invalide' USING ERRCODE = '22023';
  END IF;
  IF p_amount IS NULL OR p_amount < 0 OR p_amount > 100000000 THEN
    RAISE EXCEPTION 'Montant invalide' USING ERRCODE = '22023';
  END IF;
  IF v_method = '' OR length(v_method) > 60 OR v_method = 'ecomfy_pay' THEN
    RAISE EXCEPTION 'Moyen de paiement obligatoire' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO c FROM public.courses WHERE id = p_course_id FOR UPDATE;

  IF EXISTS (SELECT 1 FROM public.enrollments e
              WHERE e.course_id = c.id AND lower(e.student_email) = v_email AND e.payment_status = 'paid') THEN
    RAISE EXCEPTION 'Cet élève a déjà un accès actif à cette formation' USING ERRCODE = 'P0001';
  END IF;

  PERFORM set_config('app.manual_course_payment', 'on', true);

  SELECT e.id INTO v_enrollment FROM public.enrollments e
   WHERE e.course_id = c.id AND lower(e.student_email) = v_email
   ORDER BY e.created_at DESC LIMIT 1;

  IF v_enrollment IS NULL THEN
    INSERT INTO public.enrollments (course_id, showcase_site_id, student_name, student_email, payment_status,
                                    payment_method, amount_paid, transaction_reference, validated_at, validated_by)
    VALUES (c.id, c.showcase_site_id, v_name, v_email, 'paid', v_method, p_amount,
            NULLIF(btrim(COALESCE(p_reference, '')), ''), now(), v_uid)
    RETURNING id INTO v_enrollment;
  ELSE
    UPDATE public.enrollments
       SET student_name = v_name, payment_status = 'paid', payment_method = v_method, amount_paid = p_amount,
           transaction_reference = NULLIF(btrim(COALESCE(p_reference, '')), ''), validated_at = now(),
           validated_by = v_uid
     WHERE id = v_enrollment;
  END IF;

  PERFORM set_config('app.manual_course_payment', 'off', true);

  SELECT u.id INTO v_student FROM auth.users u WHERE lower(u.email) = v_email LIMIT 1;
  IF v_student IS NOT NULL THEN
    INSERT INTO public.student_access (enrollment_id, user_id, course_id, is_active, access_expires_at)
    VALUES (v_enrollment, v_student, c.id, true, NULL)
    ON CONFLICT (user_id, course_id) DO UPDATE
       SET enrollment_id = EXCLUDED.enrollment_id, is_active = true, access_expires_at = NULL, access_granted_at = now();
  END IF;

  RETURN jsonb_build_object('enrollment_id', v_enrollment, 'has_account', v_student IS NOT NULL);
END;
$$;

REVOKE ALL ON FUNCTION public.record_manual_course_payment(uuid, text, text, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_manual_course_payment(uuid, text, text, numeric, text, text) TO authenticated;
