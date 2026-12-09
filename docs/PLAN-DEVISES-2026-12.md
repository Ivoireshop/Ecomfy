# Devises : prix convertis pour les acheteurs, réglés par les fondateurs

## Contexte
Des acheteurs à l'étranger (France, États-Unis…) doivent lire les prix dans leur devise. XOF reste la référence.

Décisions prises :
- **Affichage converti seulement** : le débit, les commandes, le portefeuille et les statistiques restent en XOF. La banque de l'acheteur convertit.
- Concerne les **acheteurs des boutiques** (pas les abonnements ni les services).
- Les **fondateurs paramètrent** les devises et saisissent les taux.
- Un **interrupteur général**, réservé aux fondateurs, active ou désactive la fonctionnalité pour toute la plateforme (pas de réglage par boutique). **Désactivée par défaut.**
- Exception au gel des fonctionnalités acceptée.

L'écran dira toujours : « Montant indicatif. Vous serez débité en FCFA, votre banque applique son propre taux. »

## Première action
Enregistrer ce plan dans `docs/PLAN-DEVISES-2026-12.md`, puis implémenter dans l'ordre : étape 0, 1, 2, 3, vérification.

## Étape 0 (recommandée, commit séparé) : verrouiller la devise côté serveur
Lu dans le code, non testé :
- `supabase/functions/ecomfy-pay-initiate/index.ts` (l. 27, 140, 185) prend `currency` du navigateur, alors que le montant est contrôlé sur des prix en XOF : risque de sous-paiement.
- `supabase/functions/ecomfy-pay-withdraw/index.ts` (l. 47, 77, 112) fait de même : un nombre débité du solde XOF peut être demandé dans une autre devise.

Correctif : refuser (400) toute devise différente de XOF dans ces deux fonctions. Un lien de paiement enregistré dans une autre devise serait alors refusé : les compter avant (lecture seule).

## 1. Base de données
Nouvelle migration `supabase/migrations/20261208100000_display_currencies.sql`, table `display_currencies` :
- `code` (3 lettres, clé), `label`, `symbol`, `decimals`
- `xof_per_unit numeric > 0` (« 1 USD = X FCFA », sens naturel à saisir)
- `is_active`, `updated_at`, `updated_by`

Interrupteur : table `currency_settings` à une seule ligne (`enabled boolean not null default false`, `updated_at`, `updated_by`). Lecture par tous, modification par `founder` / `co_founder` seulement. La couper conserve les devises et les taux.

Règles : XOF non stockée (référence implicite) ; EUR forcée à 655,957 par contrainte. Données initiales : EUR active, USD inactive jusqu'à la saisie d'un taux.

RLS sur le modèle de `20261107100000_subscription_plans_settings.sql` : lecture des devises actives par `anon` et `authenticated` ; lecture complète et écriture réservées à `founder` / `co_founder` via `has_role`.

## 2. Écran fondateur
`src/components/founder/FounderCurrenciesPanel.tsx`, nouvel onglet « Devises » dans `src/pages/FounderDashboard.tsx` (à côté de « Retraits », même modèle que `FounderWithdrawalsPanel`) :
- en tête, l'interrupteur « Conversion des prix pour les acheteurs » avec son état clairement affiché ;
- ajouter, modifier, activer, désactiver une devise (possible même interrupteur coupé, pour préparer avant d'activer) ;
- date de dernière mise à jour, alerte si un taux variable a plus de 7 jours ;
- aperçu « 10 000 FCFA ≈ … » avant enregistrement ;
- bouton « Proposer le taux du jour » : lit un service public gratuit (open.er-api.com, conditions d'usage et attribution à vérifier), préremplit le champ, le fondateur valide. Ajouter le domaine au `connect-src` de `public/.htaccess` et `vercel.json`.

## 3. Boutique (acheteur)
- `src/lib/displayCurrency.ts` : fonctions pures de conversion et de format (`Intl.NumberFormat`), réutilisant `toFcfa` de `src/lib/shopFinance.ts` si un produit n'est pas en XOF (sans parité connue : aucune conversion affichée).
- `useDisplayCurrency` : lit l'interrupteur et les devises actives sans bloquer le rendu, mémorise le choix en `localStorage`. Interrupteur coupé, ou lecture en échec : ni sélecteur ni prix converti, la boutique s'affiche comme aujourd'hui. La coupure prend effet au chargement suivant de la page.
- Devise par défaut d'après le **fuseau horaire** (Europe/Paris → EUR, America/New_York → USD, sinon XOF), seulement si elle est active. La langue du navigateur n'est pas fiable : `fr-FR` est courant en Côte d'Ivoire.
- `<CurrencySelector>` dans l'en-tête de la boutique et de la fiche produit, masqué si aucune devise active.
- Révisé pendant la recette (08/12) : la devise choisie **remplace** le prix FCFA, sans « ≈ », arrondie au centime supérieur (9 900 FCFA = 15,10 €). Le FCFA réellement payé reste affiché au panier, au total et sur le bouton de paiement (« Vous payez … FCFA »).

À brancher sur :
- `src/pages/ShopView.tsx`, `src/pages/ProductView.tsx` (cartes, prix, panier, total)
- `src/pages/EcomfyPayCheckout.tsx` (avec la mention du débit en FCFA)
- `src/lib/shopThemes/themes/*`, `src/lib/productThemes/ThemeShared.tsx`, `themes/luxury-dark.tsx`, `themes/promo-offer.tsx`
- `src/components/shop/HomepageBuilder/sections/` (grille, mis en avant, commande produit unique)

Inchangés en XOF : commandes, Meta Pixel/CAPI, JSON-LD, messages WhatsApp, e-mails, tableaux marchands.

## Vérification
- Tests vitest sur `displayCurrency.ts` : parité EUR, arrondis, devise inconnue, détection par fuseau.
- Migration sur une base jetable : un visiteur et un marchand ne peuvent rien écrire, un fondateur peut, le taux EUR ne peut pas changer.
- Interrupteur : coupé, la boutique est identique à aujourd'hui ; activé, le sélecteur apparaît ; recoupé, il disparaît même avec un choix EUR mémorisé.
- Lint, types, tests, build.
- Recette Chrome sur la dev, en naviguant par les menus : fondateur règle USD, puis boutique, fiche produit, panier, paiement sandbox (montant débité identique en XOF), mobile.
- Paiement par carte internationale : à vérifier en sandbox GeniusPay, sans quoi un acheteur étranger verra le prix sans pouvoir payer en ligne.

## Livraison
Dev seulement ; aucun commit ni déploiement sans accord ; jamais de `db push`. Guide `docs/DEPLOIEMENT-DEVISES-2026-12.md` (prod : migration avant le front).

## Plus tard, hors de ce plan
Débit réel en EUR/USD : taux figé par commande, montants en centimes, contrôles des webhooks à revoir.
