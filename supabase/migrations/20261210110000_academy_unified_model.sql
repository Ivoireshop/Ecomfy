-- Académie unifiée, lot 2 : la vitrine /academy lit les formations en base (plus de liste écrite dans le code).
-- Plan : docs/PLAN-ACADEMIE-UNIFIEE-2026-12.md   Suppose 20261210100000_academy_authoring_rights.sql.
--
--   * courses : colonnes de vitrine (catégorie, statut, mise en avant, points clés, mots-clés, bouton d'action, ordre,
--     inclusion dans le Pass Premium). Une formation d'Académie est marquée is_academy ; les autres formations du LMS
--     ne changent pas.
--   * academy_status (draft / coming_soon / published) pilote is_published, qui reste la vérité des règles existantes.
--   * Accès (academy_has_access) : auteur ou administrateur, OU formation publiée et (gratuite, OU achetée
--     [student_access actif], OU incluse dans le Pass Premium et abonnement premium_academy_pro actif).
--   * academy_catalog()     : ce qu'affiche la vitrine ; le lien vidéo n'est envoyé qu'à qui a accès.
--   * academy_mark_lesson() : progression en base (remplace le localStorage), refusée sans accès.
--   * Reprise des 9 vidéos de src/pages/Academy.tsx (2 publiées, 7 « bientôt »), idempotente par academy_key.
-- Idempotente.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Colonnes de vitrine
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS is_academy          boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS academy_key         text,
  ADD COLUMN IF NOT EXISTS academy_category    text,
  ADD COLUMN IF NOT EXISTS academy_status      text NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS is_featured         boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS key_points          text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS tags                text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS action_label        text,
  ADD COLUMN IF NOT EXISTS action_route        text,
  ADD COLUMN IF NOT EXISTS sort_order          integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS included_in_premium boolean NOT NULL DEFAULT true;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'courses_academy_status_check') THEN
    ALTER TABLE public.courses ADD CONSTRAINT courses_academy_status_check
      CHECK (academy_status IN ('draft', 'coming_soon', 'published'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'courses_academy_category_check') THEN
    ALTER TABLE public.courses ADD CONSTRAINT courses_academy_category_check
      CHECK (academy_category IS NULL OR academy_category IN ('ecomfy', 'facebook', 'sales'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'courses_academy_needs_category') THEN
    ALTER TABLE public.courses ADD CONSTRAINT courses_academy_needs_category
      CHECK (NOT is_academy OR academy_category IS NOT NULL);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'courses_action_pair_check') THEN
    -- Libellé et page cible vont ensemble ; la page est un chemin interne (la liste fermée est tenue par l'écran).
    ALTER TABLE public.courses ADD CONSTRAINT courses_action_pair_check
      CHECK ((action_label IS NULL) = (action_route IS NULL)
             AND (action_label IS NULL OR btrim(action_label) <> '')
             AND (action_route IS NULL OR action_route ~ '^/[a-z0-9/_-]*$'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'courses_key_points_check') THEN
    ALTER TABLE public.courses ADD CONSTRAINT courses_key_points_check CHECK (cardinality(key_points) <= 6);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'courses_tags_check') THEN
    ALTER TABLE public.courses ADD CONSTRAINT courses_tags_check CHECK (cardinality(tags) <= 10);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS courses_academy_key_uidx ON public.courses (academy_key) WHERE academy_key IS NOT NULL;
-- Un seul « Tutoriel Officiel Recommandé » à la fois.
CREATE UNIQUE INDEX IF NOT EXISTS courses_academy_featured_uidx ON public.courses ((true)) WHERE is_academy AND is_featured;
CREATE INDEX IF NOT EXISTS courses_academy_order_idx ON public.courses (sort_order, created_at) WHERE is_academy;

-- Les nouvelles colonnes ne sont pas lisibles par les visiteurs anonymes (droits par colonne de 20260718103421) :
-- la vitrine est réservée aux comptes connectés et passe par academy_catalog().

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Statut -> is_published
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.courses_sync_academy_status()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.is_academy THEN
    NEW.is_published := (NEW.academy_status = 'published');
  END IF;
  IF NOT NEW.is_academy THEN
    NEW.is_featured := false;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_courses_sync_academy_status ON public.courses;
CREATE TRIGGER trg_courses_sync_academy_status
  BEFORE INSERT OR UPDATE ON public.courses
  FOR EACH ROW EXECUTE FUNCTION public.courses_sync_academy_status();

-- Supprimer une formation efface en cascade inscriptions et accès achetés : refusé dès qu'il y a une inscription.
-- (Un co-fondateur ne voit pas les inscriptions du fondateur : l'écran seul ne suffit pas.)
CREATE OR REPLACE FUNCTION public.courses_guard_academy_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF OLD.is_academy AND EXISTS (SELECT 1 FROM public.enrollments e WHERE e.course_id = OLD.id) THEN
    RAISE EXCEPTION 'Formation avec des élèves inscrits : repassez-la en brouillon au lieu de la supprimer.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_courses_guard_academy_delete ON public.courses;
CREATE TRIGGER trg_courses_guard_academy_delete
  BEFORE DELETE ON public.courses
  FOR EACH ROW EXECUTE FUNCTION public.courses_guard_academy_delete();

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Accès
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_academy_premium(p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p_uid IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.subscriptions s
     WHERE s.user_id = p_uid
       AND s.plan_code = 'premium_academy_pro'
       AND s.status = 'active'
       AND s.end_date IS NOT NULL AND s.end_date > now()
  );
$$;

CREATE OR REPLACE FUNCTION public.academy_has_access(p_course_id uuid, p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p_uid IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.courses c
     WHERE c.id = p_course_id
       AND c.is_academy
       AND (
         public.can_manage_course(c.id, p_uid)
         OR (c.is_published AND (
              COALESCE(c.price, 0) = 0
              OR EXISTS (SELECT 1 FROM public.student_access sa
                          WHERE sa.course_id = c.id AND sa.user_id = p_uid AND sa.is_active
                            AND (sa.access_expires_at IS NULL OR sa.access_expires_at > now()))
              OR (c.included_in_premium AND public.has_academy_premium(p_uid))
            ))
       )
  );
$$;

REVOKE ALL ON FUNCTION public.has_academy_premium(uuid)       FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.academy_has_access(uuid, uuid)  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_academy_premium(uuid)      TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.academy_has_access(uuid, uuid) TO authenticated, service_role;

-- Lecture des modules et leçons d'Académie pour qui y a accès (les règles par student_access restent).
DROP POLICY IF EXISTS "Academy learners can view modules" ON public.course_modules;
CREATE POLICY "Academy learners can view modules"
  ON public.course_modules FOR SELECT TO authenticated
  USING (is_published = true AND public.academy_has_access(course_id, auth.uid()));

DROP POLICY IF EXISTS "Academy learners can view contents" ON public.module_contents;
CREATE POLICY "Academy learners can view contents"
  ON public.module_contents FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.course_modules m
     WHERE m.id = module_contents.module_id
       AND m.is_published = true
       AND public.academy_has_access(m.course_id, auth.uid())
  ));

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Catalogue de la vitrine
-- ---------------------------------------------------------------------------------------------------------------
-- Paginé par le serveur : catégorie et recherche filtrent avant le découpage en pages ; total_count = nombre de
-- lignes correspondant aux filtres (toutes pages). Sans paramètre : tout le catalogue.
DROP FUNCTION IF EXISTS public.academy_overview();
DROP FUNCTION IF EXISTS public.academy_catalog();
DROP FUNCTION IF EXISTS public.academy_catalog(text, text, integer, integer);
CREATE FUNCTION public.academy_catalog(
  p_category text DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_limit integer DEFAULT NULL,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  academy_key text,
  title text,
  description text,
  academy_category text,
  level text,
  tags text[],
  key_points text[],
  action_label text,
  action_route text,
  is_featured boolean,
  sort_order integer,
  status text,
  price numeric,
  currency text,
  included_in_premium boolean,
  image_url text,
  lesson_count integer,
  duration_label text,
  has_access boolean,
  completed boolean,
  video_url text,
  lesson_id uuid,
  total_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH me AS (SELECT auth.uid() AS uid),
  -- Recherche : texte libre, jokers neutralisés.
  q AS (SELECT NULLIF(btrim(COALESCE(p_search, '')), '') AS term),
  base AS (
    SELECT c.*, public.academy_has_access(c.id, (SELECT uid FROM me)) AS access
      FROM public.courses c
     WHERE c.is_academy AND c.academy_status IN ('coming_soon', 'published')
       AND (SELECT uid FROM me) IS NOT NULL
       AND (p_category IS NULL OR c.academy_category = p_category)
       AND ((SELECT term FROM q) IS NULL
            OR strpos(lower(c.title), lower((SELECT term FROM q))) > 0
            OR strpos(lower(COALESCE(c.description, '')), lower((SELECT term FROM q))) > 0
            OR EXISTS (SELECT 1 FROM unnest(c.tags) t WHERE strpos(lower(t), lower((SELECT term FROM q))) > 0))
  ),
  page AS (
    SELECT b.*, count(*) OVER () AS total
      FROM base b
     ORDER BY b.sort_order, b.created_at, b.id
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 1000), 1), 1000)
    OFFSET GREATEST(COALESCE(p_offset, 0), 0)
  ),
  lessons AS (
    SELECT m.course_id, mc.id AS content_id, mc.content_url, mc.duration_minutes,
           COALESCE(mc.is_mandatory, true) AS mandatory,
           row_number() OVER (PARTITION BY m.course_id ORDER BY m.module_order, mc.content_order, mc.created_at) AS rn
      FROM public.course_modules m
      JOIN public.module_contents mc ON mc.module_id = m.id
     WHERE m.is_published AND m.course_id IN (SELECT pg.id FROM page pg)
  ),
  agg AS (
    SELECT l.course_id,
           count(*)::int AS n,
           sum(COALESCE(l.duration_minutes, 0))::int AS mins,
           count(*) FILTER (WHERE l.mandatory)::int AS n_mand,
           count(*) FILTER (WHERE l.mandatory AND EXISTS (
             SELECT 1 FROM public.student_progress sp
              WHERE sp.user_id = (SELECT uid FROM me) AND sp.content_id = l.content_id AND sp.is_completed
           ))::int AS n_done
      FROM lessons l
     GROUP BY l.course_id
  )
  SELECT b.id, b.academy_key, b.title, b.description, b.academy_category, b.level, b.tags, b.key_points,
         b.action_label, b.action_route, b.is_featured, b.sort_order, b.academy_status,
         b.price, b.currency, b.included_in_premium, b.image_url,
         COALESCE(a.n, 0),
         CASE WHEN COALESCE(a.mins, 0) > 0 THEN a.mins || ' min' ELSE b.duration END,
         b.access AND b.academy_status = 'published',
         b.academy_status = 'published' AND COALESCE(a.n_mand, 0) > 0 AND a.n_done = a.n_mand,
         CASE WHEN b.access AND b.academy_status = 'published' AND a.n = 1 THEN l1.content_url END,
         CASE WHEN b.access AND b.academy_status = 'published' AND a.n = 1 THEN l1.content_id END,
         b.total
    FROM page b
    LEFT JOIN agg a ON a.course_id = b.id
    LEFT JOIN lessons l1 ON l1.course_id = b.id AND l1.rn = 1
   ORDER BY b.sort_order, b.created_at, b.id;
$$;

REVOKE ALL ON FUNCTION public.academy_catalog(text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.academy_catalog(text, text, integer, integer) TO authenticated, service_role;

-- Bandeau et bloc recommandé de la vitrine : compteurs sur tout le catalogue (pas seulement la page affichée).
CREATE FUNCTION public.academy_overview()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH c AS (SELECT * FROM public.academy_catalog())
  SELECT jsonb_build_object(
    'listed',    (SELECT count(*) FROM c),
    'published', (SELECT count(*) FROM c WHERE c.status = 'published'),
    'open',      (SELECT count(*) FROM c WHERE c.status = 'published' AND c.has_access),
    'completed', (SELECT count(*) FROM c WHERE c.status = 'published' AND c.has_access AND c.completed),
    -- Mis en avant par le fondateur, sinon le premier publié.
    'featured',  (SELECT to_jsonb(f) FROM c f WHERE f.status = 'published'
                   ORDER BY f.is_featured DESC, f.sort_order, f.id LIMIT 1)
  );
$$;

REVOKE ALL ON FUNCTION public.academy_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.academy_overview() TO authenticated, service_role;

-- Ordre d'affichage : déplace un contenu d'un rang (fonctionne d'une page à l'autre), renumérote 10, 20, 30…
CREATE OR REPLACE FUNCTION public.academy_move(p_course_id uuid, p_delta integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_rank bigint;
  v_target bigint;
  v_count bigint;
BEGIN
  IF NOT public.is_course_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Réservé aux fondateurs et co-fondateurs' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.courses WHERE is_academy FOR UPDATE;

  SELECT o.rn, o.cnt INTO v_rank, v_count FROM (
    SELECT c.id, row_number() OVER (ORDER BY c.sort_order, c.created_at, c.id) AS rn, count(*) OVER () AS cnt
      FROM public.courses c WHERE c.is_academy
  ) o WHERE o.id = p_course_id;
  IF v_rank IS NULL THEN
    RAISE EXCEPTION 'Contenu introuvable' USING ERRCODE = 'P0002';
  END IF;

  v_target := v_rank + sign(COALESCE(p_delta, 0));
  IF v_target < 1 OR v_target > v_count OR v_target = v_rank THEN
    RETURN;
  END IF;

  UPDATE public.courses c
     SET sort_order = (CASE WHEN o.rn = v_rank THEN v_target WHEN o.rn = v_target THEN v_rank ELSE o.rn END)::int * 10
    FROM (
      SELECT x.id, row_number() OVER (ORDER BY x.sort_order, x.created_at, x.id) AS rn
        FROM public.courses x WHERE x.is_academy
    ) o
   WHERE c.id = o.id
     AND c.sort_order IS DISTINCT FROM (CASE WHEN o.rn = v_rank THEN v_target WHEN o.rn = v_target THEN v_rank ELSE o.rn END)::int * 10;
END;
$$;

REVOKE ALL ON FUNCTION public.academy_move(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.academy_move(uuid, integer) TO authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 5. Progression
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.academy_mark_lesson(p_content_id uuid, p_done boolean DEFAULT true)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_module uuid;
  v_course uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Connexion requise' USING ERRCODE = '42501';
  END IF;

  SELECT m.id, m.course_id INTO v_module, v_course
    FROM public.module_contents mc
    JOIN public.course_modules m ON m.id = mc.module_id
    JOIN public.courses c ON c.id = m.course_id
   WHERE mc.id = p_content_id AND c.is_academy AND m.is_published;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Leçon introuvable' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.academy_has_access(v_course, v_uid) THEN
    RAISE EXCEPTION 'Accès refusé à cette formation' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.student_progress (user_id, course_id, module_id, content_id, is_completed, completion_percentage,
                                       completed_at, last_accessed_at)
  VALUES (v_uid, v_course, v_module, p_content_id, COALESCE(p_done, false),
          CASE WHEN p_done THEN 100 ELSE 0 END, CASE WHEN p_done THEN now() END, now())
  ON CONFLICT (user_id, content_id) DO UPDATE
     SET is_completed = EXCLUDED.is_completed,
         completion_percentage = EXCLUDED.completion_percentage,
         completed_at = EXCLUDED.completed_at,
         last_accessed_at = now();

  RETURN jsonb_build_object('content_id', p_content_id, 'completed', COALESCE(p_done, false));
END;
$$;

REVOKE ALL ON FUNCTION public.academy_mark_lesson(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.academy_mark_lesson(uuid, boolean) TO authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 6. Reprise des 9 vidéos de src/pages/Academy.tsx
-- ---------------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  v_owner uuid;
  v_course uuid;
  v_module uuid;
  r record;
BEGIN
  -- Propriétaire : le plus ancien fondateur (NULL sur une base sans fondateur : les administrateurs gèrent quand même).
  SELECT ur.user_id INTO v_owner FROM public.user_roles ur
   WHERE ur.role = 'founder'::public.app_role ORDER BY ur.created_at NULLS LAST, ur.user_id LIMIT 1;

  FOR r IN
    SELECT * FROM (VALUES
      ('vid-ecomfy-config-main', 10, 'published', true, 'ecomfy', 'Débutant',
       'Création et Paramétrage complet de votre boutique Ecomfy',
       'Tutoriel officiel pas à pas : apprenez à créer votre boutique en ligne, ajouter vos produits, configurer les paiements Mobile Money (Orange Money, MTN, Moov, Wave) & Cash à la livraison, et lancer vos ventes.',
       'https://youtu.be/XOfjv1oX7Dc', 15,
       ARRAY['Prise en main', 'Boutique Ecomfy', 'Configuration', 'Mobile Money'],
       ARRAY['Choix du nom de boutique & sous-domaine personnalisé',
             'Ajout de produits avec photos HD, prix en FCFA & descriptions',
             'Configuration des modes de paiement (Mobile Money & Cash)',
             'Paramétrage du numéro WhatsApp pour recevoir les commandes'],
       'Créer/Paramétrer ma boutique', '/shop-manager'),
      ('vid-ecomfy-checkout-setup', 20, 'published', false, 'ecomfy', 'Tous niveaux',
       'Comment PARAMÉTRER le CHECKOUT de sa boutique E-commerce ? | Guide complet',
       'Tutoriel complet pas à pas : découvrez comment configurer le tunnel de commande (Checkout Single-Page) de votre boutique Ecomfy, personnaliser le formulaire client et maximiser vos ventes.',
       'https://youtu.be/vQxOtzYwS68', 12,
       ARRAY['Checkout', 'Tunnel de commande', 'Configuration', 'Paiements', 'Conversion'],
       ARRAY['Paramétrage du Checkout Single-Page ultra-rapide',
             'Personnalisation des champs du formulaire de commande client',
             'Activation des modes de paiement Cash à la livraison & Mobile Money',
             'Réduction des abandons de panier et optimisation du taux de conversion'],
       'Paramétrer mon Checkout', '/shop-manager'),
      ('vid-ecomfy-products', 30, 'coming_soon', false, 'ecomfy', 'Intermédiaire',
       'Optimiser vos fiches produits pour doubler vos conversions',
       'Découvrez comment rendre vos produits irrésistibles grâce aux comptes à rebours d''urgence, à la jauge de stock animée et aux offres par lots (bundles).',
       NULL, 10,
       ARRAY['Conversion', 'Fiches Produits', 'Bundles'],
       ARRAY['Activer le compte à rebours d''urgence',
             'Ajouter des offres groupées (1 acheté = le 2ème à -50%)',
             'Rédiger des avis clients persuasifs'],
       'Gérer mes produits', '/shop-manager'),
      ('vid-ecomfy-branding', 40, 'coming_soon', false, 'ecomfy', 'Débutant',
       'Personnaliser le thème et l''identité visuelle de votre vitrine',
       'Apprenez à adapter la couleur principale, le logo et l''ambiance visuelle de votre boutique pour refléter une marque ultra-professionnelle.',
       NULL, 8,
       ARRAY['Branding', 'Design', 'Couleurs'],
       ARRAY['Sélection de la couleur primaire dynamique',
             'Import du logo et de la favicon',
             'Aperçu mobile et ordinateur en direct'],
       NULL, NULL),
      ('vid-fb-business-setup', 50, 'coming_soon', false, 'facebook', 'Débutant',
       'Créer et configurer un compte Facebook Business Manager',
       'Guide stratégique pour créer proprement votre Business Manager Facebook, lier votre page professionnelle et sécuriser vos actifs publicitaires.',
       NULL, 12,
       ARRAY['FB Ads', 'Business Manager', 'Configuration'],
       ARRAY['Création de la page Facebook pro et du compte publicitaire',
             'Configuration de la devise FCFA et des cartes de paiement',
             'Sécurisation à double facteur pour éviter le blocage'],
       NULL, NULL),
      ('vid-fb-first-campaign', 60, 'coming_soon', false, 'facebook', 'Avancé',
       'Lancer votre première campagne publicitaire rentable',
       'Comment structurer une campagne de vente directe ou de redirection WhatsApp rentable avec ciblage géographique précis en Afrique.',
       NULL, 18,
       ARRAY['FB Ads', 'Ciblage', 'ROI', 'Budget'],
       ARRAY['Définition du budget quotidien adapté',
             'Ciblage par ville, centres d''intérêt et tranche d''âge',
             'Configuration des objectifs de conversion et messages'],
       'Générer des visuels avec le Studio IA', '/studio'),
      ('vid-fb-creatives-ai', 70, 'coming_soon', false, 'facebook', 'Tous niveaux',
       'Générer des visuels & vidéos publicitaires percutants avec le Studio IA',
       'Créez des contenus visuels HD de niveau agence en 1 clic grâce à l''IA d''Ecomfy pour captiver l''attention dans le fil d''actualité Facebook.',
       NULL, 9,
       ARRAY['Studio IA', 'Créatives', 'Visuels HD'],
       ARRAY['Création d''images produits sur fond studio',
             'Génération de voix-off et vidéos publicitaires',
             'Formats adaptés pour Reels & Stories Facebook/Instagram'],
       'Ouvrir le Studio IA', '/studio'),
      ('vid-sales-whatsapp', 80, 'coming_soon', false, 'sales', 'Intermédiaire',
       'Convertir vos prospects Facebook en acheteurs sur WhatsApp',
       'Mettez en place un système d''accueil et de closing ultra efficace pour clore les ventes WhatsApp rapidement dès le premier message.',
       NULL, 11,
       ARRAY['WhatsApp', 'Closing', 'Scripts Vente'],
       ARRAY['Configuration des réponses automatiques WhatsApp Business',
             'Script de qualification rapide du client',
             'Lien direct vers le bon de commande Ecomfy'],
       NULL, NULL),
      ('vid-sales-retention', 90, 'coming_soon', false, 'sales', 'Tous niveaux',
       'Techniques de relance client et livraison pour tripler vos revenus',
       'Comment gérer le suivi des livraisons avec vos livreurs et relancer les paniers abandonnés ou anciens clients avec de nouvelles offres.',
       NULL, 14,
       ARRAY['Livraison', 'Fidélisation', 'Relances'],
       ARRAY['Attribution des commandes aux livreurs',
             'Relance automatique des commandes en attente',
             'Stratégies de ré-achat auprès de la base client'],
       'Gérer mes livraisons', '/delivery-dashboard')
    ) AS v(key, ord, status, featured, cat, lvl, title, descr, video, minutes, tags, points, act_label, act_route)
  LOOP
    INSERT INTO public.courses (title, description, short_description, user_id, category, price, currency, level, duration,
                                is_academy, academy_key, academy_category, academy_status, is_featured, key_points, tags,
                                action_label, action_route, sort_order, included_in_premium)
    VALUES (r.title, r.descr, NULL, v_owner, 'academie', 0, 'XOF', r.lvl, r.minutes || ' min',
            true, r.key, r.cat, r.status, r.featured, r.points, r.tags,
            r.act_label, r.act_route, r.ord, true)
    ON CONFLICT (academy_key) WHERE academy_key IS NOT NULL DO NOTHING
    RETURNING id INTO v_course;

    -- Leçon vidéo seulement pour une formation créée à l'instant et dont la vidéo existe.
    IF v_course IS NOT NULL AND r.video IS NOT NULL THEN
      INSERT INTO public.course_modules (course_id, title, module_order, is_published)
      VALUES (v_course, 'Tutoriel', 1, true)
      RETURNING id INTO v_module;
      INSERT INTO public.module_contents (module_id, title, content_type, content_url, duration_minutes, content_order,
                                          is_mandatory)
      VALUES (v_module, r.title, 'video', r.video, r.minutes, 1, true);
    END IF;
    v_course := NULL;
  END LOOP;
END $$;
