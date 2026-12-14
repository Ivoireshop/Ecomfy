# Déploiement : devises d'affichage et verrou XOF

État au 08/12/2026 : appliqué sur la **dev** seulement, non commité. Plan : `docs/PLAN-DEVISES-2026-12.md`.

## Ordre en production
Jamais `supabase db push`. Appliquer les fichiers un par un.

1. Contrôle en lecture seule, qui doit ne renvoyer aucune ligne :
   ```sql
   SELECT 'retrait', currency, count(*) FROM public.withdrawal_requests WHERE currency <> 'XOF' GROUP BY 2
   UNION ALL SELECT 'lien', currency, count(*) FROM public.ecomfy_payment_links WHERE currency <> 'XOF' GROUP BY 2;
   ```
2. Migrations : `20261208090000_withdrawals_xof_only.sql`, puis `20261208100000_display_currencies.sql`.
3. Edge Functions : `ecomfy-pay-initiate`, `ecomfy-pay-withdraw`.
4. Front (VPS, voir [`DEPLOIEMENT-FRONT-VPS.md`](DEPLOIEMENT-FRONT-VPS.md)), avec `public/.htaccess` (ajout de `https://open.er-api.com` à `connect-src`).

La fonctionnalité arrive **coupée**. Pour l'ouvrir : tableau de bord fondateur, onglet « Devises », saisir le taux USD, activer.

## Retour arrière
Couper l'interrupteur suffit : les boutiques n'affichent plus que le FCFA (au chargement suivant).

## Exploitation
- Les taux autres que l'euro sont saisis à la main ; l'écran alerte après 7 jours.
- « Proposer le taux du jour » utilise open.er-api.com, qui exige le lien d'attribution présent dans l'interface.
- Tests des droits : `supabase/tests/display_currencies_cases.sql` sur la base de `scripts/replay-migrations.sh --keep`.

## Non vérifié
- Paiement sandbox de bout en bout avec une devise affichée, et paiement par carte internationale chez GeniusPay.
- Page d'un lien de paiement, thèmes de boutique et de fiche produit, sections de la page d'accueil.
- Retrait sur la dev après le verrou ; téléphone réel.
