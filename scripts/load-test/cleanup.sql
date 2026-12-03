-- Serveur de TEST uniquement : supprime les visites créées par le test de charge.
DELETE FROM public.shop_visits WHERE session_id LIKE 'loadtest-%';
