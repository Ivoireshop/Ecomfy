-- Annonces du fondateur (maintenance programmée, incident, information) affichées en bandeau aux utilisateurs connectés.
--   * lecture : utilisateurs connectés, annonces publiées et dans leur fenêtre d'affichage ; fondateurs : tout ;
--   * écriture : fondateurs / co-fondateurs seulement ; auteur et dates posés par la base.
-- Idempotente.

CREATE TABLE IF NOT EXISTS public.announcements (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind         text NOT NULL DEFAULT 'info' CHECK (kind IN ('info', 'maintenance', 'incident', 'success')),
  title        text NOT NULL CHECK (btrim(title) <> '' AND char_length(title) <= 120),
  message      text CHECK (message IS NULL OR char_length(message) <= 400),
  link_url     text CHECK (link_url IS NULL OR link_url ~ '^https?://'),
  -- Fenêtre pendant laquelle le bandeau est visible.
  show_from    timestamptz NOT NULL DEFAULT now(),
  show_until   timestamptz,
  -- Fenêtre de l'événement annoncé (ex. maintenance 14:15 – 15:15), affichée dans le bandeau.
  event_start  timestamptz,
  event_end    timestamptz,
  dismissible  boolean NOT NULL DEFAULT true,
  is_published boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT announcements_show_order CHECK (show_until IS NULL OR show_until > show_from),
  CONSTRAINT announcements_event_order CHECK (event_end IS NULL OR event_start IS NULL OR event_end >= event_start)
);

CREATE INDEX IF NOT EXISTS announcements_show_idx ON public.announcements (is_published, show_from, show_until);

CREATE OR REPLACE FUNCTION public.stamp_announcement()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := auth.uid();
    NEW.created_at := now();
  ELSE
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stamp_announcement ON public.announcements;
CREATE TRIGGER trg_stamp_announcement BEFORE INSERT OR UPDATE ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION public.stamp_announcement();

ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Annonces actives lisibles" ON public.announcements;
CREATE POLICY "Annonces actives lisibles" ON public.announcements FOR SELECT TO authenticated
  USING (is_published AND show_from <= now() AND (show_until IS NULL OR show_until > now()));

DROP POLICY IF EXISTS "Annonces (fondateurs)" ON public.announcements;
CREATE POLICY "Annonces (fondateurs)" ON public.announcements FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'founder') OR public.has_role(auth.uid(), 'co_founder'))
  WITH CHECK (public.has_role(auth.uid(), 'founder') OR public.has_role(auth.uid(), 'co_founder'));

-- Les visiteurs (anon) ne voient aucune annonce.
REVOKE ALL ON public.announcements FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.announcements TO authenticated;
GRANT ALL ON public.announcements TO service_role;
