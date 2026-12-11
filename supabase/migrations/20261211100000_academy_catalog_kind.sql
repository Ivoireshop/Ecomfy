-- Académie : la vitrine sépare « Nos formations » (payantes ou à plusieurs leçons) des tutoriels.
-- Chaque section étant paginée par le serveur, academy_catalog() reçoit p_kind ('course' | 'tutorial' | NULL = tout).
-- Suppose 20261210110000_academy_unified_model.sql. Idempotente. À passer AVANT le front.

DROP FUNCTION IF EXISTS public.academy_catalog(text, text, integer, integer);
DROP FUNCTION IF EXISTS public.academy_catalog(text, text, integer, integer, text);
CREATE FUNCTION public.academy_catalog(
  p_category text DEFAULT NULL,
  p_search text DEFAULT NULL,
  p_limit integer DEFAULT NULL,
  p_offset integer DEFAULT 0,
  p_kind text DEFAULT NULL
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
       -- Formation : payante, ou plus d'une leçon publiée. Tutoriel : tout le reste.
       AND (p_kind IS NULL OR (p_kind = 'course') = (
             COALESCE(c.price, 0) > 0
             OR (SELECT count(*) FROM public.course_modules km
                   JOIN public.module_contents kc ON kc.module_id = km.id
                  WHERE km.course_id = c.id AND km.is_published) > 1))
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

REVOKE ALL ON FUNCTION public.academy_catalog(text, text, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.academy_catalog(text, text, integer, integer, text) TO authenticated, service_role;
