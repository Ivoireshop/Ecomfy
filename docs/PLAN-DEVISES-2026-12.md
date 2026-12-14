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
- bouton « Proposer le taux du jour » : lit un service public gratuit (open.er-api.com, conditions d'usage et attribution à vérifier), préremplit le champ, le fondateur valide. Ajouter le domaine au `connect-src` de `public/.htaccess` (`vercel.json` n'est plus utilisé en prod depuis le 14/12/2026).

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

## Étude du 09/12 : détection de la devise par adresse IP (non implémentée)

Constat : la détection actuelle lit le fuseau horaire du navigateur. Un VPN change l'IP mais pas le fuseau : un testeur connecté par VPN aux États-Unis voit toujours le FCFA. Il n'y a pas de bug.

### Ordre de décision proposé
1. Devise choisie à la main par le visiteur (`localStorage`) : toujours prioritaire.
2. Pays déduit de l'IP, converti en devise, si cette devise est active.
3. Fuseau horaire (comportement actuel), si l'IP est inconnue ou si la lecture échoue.
4. XOF.

Le sélecteur reste indispensable : un expatrié ou un voyageur n'est pas dans le pays de sa devise, et une IP peut se tromper (VPN, réseau d'entreprise, mobile).

### Où lire l'IP
| Option | Avantages | Limites |
|---|---|---|
| **A. Edge Function `geo-country` + service externe** (country.is, sans clé, usage commercial annoncé libre, 10 requêtes/s/IP, pas de SLA) | Même origine que l'API : pas de changement de CSP ; la fonction lit l'IP dans `x-forwarded-for` (déjà utilisé par `ecomfy-pay-initiate`) ; le navigateur n'appelle pas le tiers | L'IP du visiteur part vers un tiers ; service gratuit sans garantie : prévoir la panne (retour au fuseau) |
| **B. Edge Function + base GeoLite2 locale** (MaxMind) | Aucune IP envoyée à un tiers ; pas de panne externe | Compte MaxMind, licence et mention obligatoire, mise à jour régulière de la base, fichier à embarquer dans la fonction : plus de travail |
| **C. En-tête du CDN** (`CF-IPCountry` chez Cloudflare, `x-vercel-ip-country` chez Vercel) | Le plus simple et sans appel externe | Dépend de l'hébergeur : à vérifier si la prod et le VPS passent par l'un d'eux ; le VPS de test ne semble pas derrière un CDN |
| D. Appel direct du navigateur à un service (ex. `cdn-cgi/trace`) | Rien à écrire côté serveur | CSP à élargir ; conditions d'usage non confirmées ; IP exposée au tiers : déconseillé |

Recommandation : **A**, avec une reprise sur C si un en-tête de pays est présent. B si la décision de confidentialité l'exige.

### Conception (option A)
- Edge Function publique `geo-country` : renvoie `{ country: "FR" }` ou `{ country: null }`. Ne stocke ni ne journalise l'IP. Délai court (2 s) ; toute erreur renvoie `null`.
- Table de correspondance pays → devise dans `displayCurrency.ts` (zone euro → EUR, US → USD, autres → aucune devise sauf si active, ajoutée par les fondateurs). Fonction pure, testée.
- Le résultat est mis en cache dans `localStorage` (un appel par visiteur et par jour) : pas d'appel à chaque page.
- Appel seulement si l'interrupteur est activé et si au moins une devise est active : rien ne part quand la fonctionnalité est coupée.
- Le prix s'affiche d'abord selon le fuseau, puis se corrige si l'IP donne une autre devise : prévoir de ne pas faire clignoter les prix (attendre le résultat 300 ms au plus, sinon le fuseau).
- Si le visiteur a choisi une devise, aucun appel.

### Décisions à prendre avant de coder
1. Option A (service externe), B (base locale) ou C (en-tête du CDN) ?
2. Confidentialité : l'IP du visiteur est transmise à un tiers dans l'option A. À mentionner dans la politique de confidentialité ?
3. Hébergement de la prod et du VPS : derrière Cloudflare ou Vercel ? (conditionne l'option C)
4. Gel des fonctionnalités : levé pour les devises, à confirmer pour ce complément.

### Vérification prévue
Tests purs (pays → devise, ordre de priorité, cache, panne), puis recette : VPN vers les États-Unis et la France, VPN coupé, choix manuel conservé, fonction arrêtée (retour au fuseau), interrupteur coupé (aucun appel réseau).
