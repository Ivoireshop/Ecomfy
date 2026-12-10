-- Académie unifiée, lot 1 : création de formations réservée aux fondateurs et co-fondateurs.
-- Plan : docs/PLAN-ACADEMIE-UNIFIEE-2026-12.md
--
-- Avant : la règle « Owners can manage their courses » (FOR ALL, auth.uid() = user_id) laissait TOUT compte connecté
-- créer, publier et modifier des formations ; modules et contenus suivaient le propriétaire de la formation.
--
-- Après :
--   * is_course_admin(uid)     : founder / co_founder. Gèrent TOUTES les formations (un co-fondateur peut reprendre
--                                le travail du fondateur).
--   * can_author_courses(uid)  : qui peut CRÉER. Aujourd'hui = is_course_admin. Ouvrir la création à d'autres comptes
--                                plus tard = modifier cette seule fonction : ils ne géreront alors que LEURS formations.
--   * can_manage_course(course, uid) : règle unique pour formations, modules et contenus.
--   * Un propriétaire qui n'est plus auteur garde la LECTURE de ses formations, modules et contenus, rien d'autre.
-- Les lectures publiques (publiées, aperçus, étudiants via student_access, fondateurs) sont inchangées.
-- Idempotente.

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Fonctions de droits
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_course_admin(p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p_uid IS NOT NULL
     AND (public.has_role(p_uid, 'founder'::public.app_role) OR public.has_role(p_uid, 'co_founder'::public.app_role));
$$;

CREATE OR REPLACE FUNCTION public.can_author_courses(p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  -- Pour ouvrir la création plus tard, élargir ici (ex. un rôle « formateur »).
  SELECT public.is_course_admin(p_uid);
$$;

CREATE OR REPLACE FUNCTION public.can_manage_course(p_course_id uuid, p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT p_uid IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM public.courses c
        WHERE c.id = p_course_id
          AND (public.is_course_admin(p_uid) OR (c.user_id = p_uid AND public.can_author_courses(p_uid)))
     );
$$;

-- Un compte ne peut interroger que ses propres droits (pas de sondage des rôles d'autrui).
CREATE OR REPLACE FUNCTION public.my_course_rights()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT jsonb_build_object(
    'can_author', public.can_author_courses(auth.uid()),
    'is_admin',   public.is_course_admin(auth.uid())
  );
$$;

REVOKE ALL ON FUNCTION public.is_course_admin(uuid)          FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_author_courses(uuid)       FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_manage_course(uuid, uuid)  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_course_rights()             FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_course_admin(uuid)         TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_author_courses(uuid)      TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_manage_course(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.my_course_rights()            TO authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. courses
-- ---------------------------------------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Owners can manage their courses" ON public.courses;
DROP POLICY IF EXISTS "Owners can view their courses"   ON public.courses;
DROP POLICY IF EXISTS "Authors can create courses"      ON public.courses;
DROP POLICY IF EXISTS "Authors can update courses"      ON public.courses;
DROP POLICY IF EXISTS "Authors can delete courses"      ON public.courses;

CREATE POLICY "Owners can view their courses"
  ON public.courses FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Authors can create courses"
  ON public.courses FOR INSERT TO authenticated
  WITH CHECK (public.can_author_courses(auth.uid()) AND user_id = auth.uid());

-- WITH CHECK : un auteur non administrateur ne peut pas céder sa formation à un autre compte.
CREATE POLICY "Authors can update courses"
  ON public.courses FOR UPDATE TO authenticated
  USING (public.is_course_admin(auth.uid()) OR (user_id = auth.uid() AND public.can_author_courses(auth.uid())))
  WITH CHECK (public.is_course_admin(auth.uid()) OR (user_id = auth.uid() AND public.can_author_courses(auth.uid())));

CREATE POLICY "Authors can delete courses"
  ON public.courses FOR DELETE TO authenticated
  USING (public.is_course_admin(auth.uid()) OR (user_id = auth.uid() AND public.can_author_courses(auth.uid())));

-- ---------------------------------------------------------------------------------------------------------------
-- 3. course_modules
-- ---------------------------------------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Course owners can manage modules"  ON public.course_modules;
DROP POLICY IF EXISTS "Course owners can view modules"    ON public.course_modules;
DROP POLICY IF EXISTS "Course authors can manage modules" ON public.course_modules;

CREATE POLICY "Course owners can view modules"
  ON public.course_modules FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.courses c WHERE c.id = course_modules.course_id AND c.user_id = auth.uid()));

CREATE POLICY "Course authors can manage modules"
  ON public.course_modules FOR ALL TO authenticated
  USING (public.can_manage_course(course_id, auth.uid()))
  WITH CHECK (public.can_manage_course(course_id, auth.uid()));

-- ---------------------------------------------------------------------------------------------------------------
-- 4. module_contents
-- ---------------------------------------------------------------------------------------------------------------
DROP POLICY IF EXISTS "Course owners can manage contents"  ON public.module_contents;
DROP POLICY IF EXISTS "Course owners can view contents"    ON public.module_contents;
DROP POLICY IF EXISTS "Course authors can manage contents" ON public.module_contents;

CREATE POLICY "Course owners can view contents"
  ON public.module_contents FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.course_modules m JOIN public.courses c ON c.id = m.course_id
     WHERE m.id = module_contents.module_id AND c.user_id = auth.uid()
  ));

CREATE POLICY "Course authors can manage contents"
  ON public.module_contents FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.course_modules m
     WHERE m.id = module_contents.module_id AND public.can_manage_course(m.course_id, auth.uid())
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.course_modules m
     WHERE m.id = module_contents.module_id AND public.can_manage_course(m.course_id, auth.uid())
  ));
