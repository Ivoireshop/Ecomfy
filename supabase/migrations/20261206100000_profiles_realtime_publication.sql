-- Crédits IA : temps réel du solde (06/12/2026).
--
-- AICreditsBadge s'abonne aux UPDATE de public.profiles (filtre id=eq.<utilisateur>) pour afficher le solde de
-- crédits achetés et les essais gratuits restants sans recharger la page. Aucune migration n'ajoutait `profiles`
-- à la publication supabase_realtime : sur le VPS (vérifié le 06/12 avec pg_publication_tables) l'abonnement était
-- refusé et le badge gardait l'ancien solde jusqu'au rechargement.
--
-- Confidentialité : le temps réel respecte la RLS. Les seules politiques SELECT de `profiles` sont « chacun sa ligne »
-- (auth.uid() = id) et la lecture fondateur/co-fondateur ; un abonné ne reçoit donc que sa propre ligne
-- (les fondateurs reçoivent déjà toutes les lignes en lecture normale). Les colonnes modifiables par l'utilisateur
-- sont limitées par GRANT UPDATE (20260604135136) ; les crédits ne changent que par fonctions serveur.
--
-- REPLICA IDENTITY par défaut (clé primaire) : suffisant, le front n'utilise que payload.new.
-- Idempotent ; ne fait rien si la publication n'existe pas (base sans Realtime).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND to_regclass('public.profiles') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'profiles'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
  END IF;
END $$;
