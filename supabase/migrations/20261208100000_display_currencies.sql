-- Devises d'affichage : les acheteurs voient un prix converti à titre indicatif. XOF reste la référence : prix,
-- commandes, paiements et portefeuilles ne changent pas.
--
--   * currency_settings  : interrupteur général (une seule ligne), coupé par défaut ;
--   * display_currencies : devises proposées et leur taux « 1 unité = X FCFA », saisi par les fondateurs.
-- Idempotente.

CREATE TABLE IF NOT EXISTS public.currency_settings (
  id          boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled     boolean NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid
);

CREATE TABLE IF NOT EXISTS public.display_currencies (
  code             text PRIMARY KEY CHECK (code ~ '^[A-Z]{3}$' AND code NOT IN ('XOF', 'XAF')),
  label            text NOT NULL CHECK (btrim(label) <> '' AND char_length(label) <= 60),
  xof_per_unit     numeric(18, 6) CHECK (xof_per_unit > 0),
  is_active        boolean NOT NULL DEFAULT false,
  rate_updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  updated_by       uuid,
  CONSTRAINT display_currencies_active_needs_rate CHECK (NOT is_active OR xof_per_unit IS NOT NULL),
  -- Parité fixe légale du franc CFA avec l'euro.
  CONSTRAINT display_currencies_eur_parity CHECK (code <> 'EUR' OR xof_per_unit IS NOT DISTINCT FROM 655.957)
);

-- Auteur et dates posés par la base, jamais par le navigateur.
CREATE OR REPLACE FUNCTION public.stamp_currency_row()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.stamp_currency_rate()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.rate_updated_at := now();
  ELSIF NEW.xof_per_unit IS DISTINCT FROM OLD.xof_per_unit THEN
    NEW.rate_updated_at := now();
  ELSE
    NEW.rate_updated_at := OLD.rate_updated_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stamp_currency_settings ON public.currency_settings;
CREATE TRIGGER trg_stamp_currency_settings BEFORE INSERT OR UPDATE ON public.currency_settings
  FOR EACH ROW EXECUTE FUNCTION public.stamp_currency_row();
DROP TRIGGER IF EXISTS trg_stamp_display_currencies ON public.display_currencies;
CREATE TRIGGER trg_stamp_display_currencies BEFORE INSERT OR UPDATE ON public.display_currencies
  FOR EACH ROW EXECUTE FUNCTION public.stamp_currency_row();
DROP TRIGGER IF EXISTS trg_stamp_display_currency_rate ON public.display_currencies;
CREATE TRIGGER trg_stamp_display_currency_rate BEFORE INSERT OR UPDATE ON public.display_currencies
  FOR EACH ROW EXECUTE FUNCTION public.stamp_currency_rate();

INSERT INTO public.currency_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
INSERT INTO public.display_currencies (code, label, xof_per_unit, is_active) VALUES
  ('EUR', 'Euro', 655.957, true),
  ('USD', 'Dollar américain', NULL, false)
ON CONFLICT (code) DO NOTHING;

-- Droits : lecture publique (devises actives), écriture réservée aux fondateurs / co-fondateurs.
ALTER TABLE public.currency_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.display_currencies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Interrupteur devises lisible" ON public.currency_settings;
CREATE POLICY "Interrupteur devises lisible" ON public.currency_settings FOR SELECT TO anon, authenticated
  USING (true);
DROP POLICY IF EXISTS "Interrupteur devises (fondateurs)" ON public.currency_settings;
CREATE POLICY "Interrupteur devises (fondateurs)" ON public.currency_settings FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'founder') OR public.has_role(auth.uid(), 'co_founder'))
  WITH CHECK (public.has_role(auth.uid(), 'founder') OR public.has_role(auth.uid(), 'co_founder'));

DROP POLICY IF EXISTS "Devises actives lisibles" ON public.display_currencies;
CREATE POLICY "Devises actives lisibles" ON public.display_currencies FOR SELECT TO anon, authenticated
  USING (is_active);
DROP POLICY IF EXISTS "Devises (fondateurs)" ON public.display_currencies;
CREATE POLICY "Devises (fondateurs)" ON public.display_currencies FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'founder') OR public.has_role(auth.uid(), 'co_founder'))
  WITH CHECK (public.has_role(auth.uid(), 'founder') OR public.has_role(auth.uid(), 'co_founder'));

REVOKE ALL ON public.currency_settings, public.display_currencies FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.currency_settings, public.display_currencies TO anon, authenticated;
GRANT UPDATE ON public.currency_settings TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.display_currencies TO authenticated;
GRANT ALL ON public.currency_settings, public.display_currencies TO service_role;
