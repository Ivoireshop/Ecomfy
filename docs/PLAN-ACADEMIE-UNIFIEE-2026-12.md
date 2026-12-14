# Académie unifiée : une seule source pour la vitrine et l'Espace Étudiant

## Contexte
Deux systèmes coexistent :
- la **vitrine Académie** (`/academy`, `src/pages/Academy.tsx`) : 9 vidéos écrites en dur dans le code (2 lisibles, 7 « bientôt disponible »), progression dans le navigateur (`localStorage`) ;
- l'**Espace Étudiant / LMS** (`/student`, `/courses-manager`) : formations en base (`courses`, `course_modules`, `module_contents`, `student_access`, `student_progress`, `course_certificates`), créables aujourd'hui par **n'importe quel compte connecté**.

Une table `academy_courses` (juin 2026) n'a jamais été branchée : elle ne sera pas utilisée et pourra être supprimée plus tard.

État de la prod au 10/12/2026 (lecture seule, faite par l'utilisateur) : **1 seule formation**, brouillon non publié, créée par le fondateur le 06/12, 1 module, 0 inscription. Aucune formation d'un autre compte à reprendre.

Décisions prises :
- **Un seul système** : celui du LMS. La vitrine n'est plus qu'une lecture de la base.
- **Création réservée aux fondateurs et co-fondateurs**, imposée dans la base (RLS), pas seulement en cachant un bouton. Ouverture aux autres plus tard.
- **Accès** : une formation est gratuite, ou payante. Payante, elle est **vendable à l'unité** et, si le fondateur le choisit, **incluse dans le Pass Premium Académie** (`premium_academy_pro`) : un abonné Premium actif y accède sans l'acheter.
- **Le design de `/academy` ne change pas** : mêmes blocs, mêmes couleurs, même ordre. Seule la source change.
- Exception au gel des fonctionnalités acceptée (10/12/2026).

## Éléments du design et leur champ

| Élément affiché | Où | Champ |
|---|---|---|
| Titre | bloc recommandé, carte, lecteur | `title` (obligatoire) |
| Description | bloc recommandé, carte, lecteur | `description` (obligatoire) |
| Vidéo YouTube | lecteur, « Ouvrir sur YouTube » | contenu vidéo de la leçon (`module_contents.content_url`), lien YouTube vérifié |
| Miniature | bloc recommandé, carte | `image_url` facultative, sinon miniature YouTube |
| Durée | badge horloge, bouton « Regarder la Vidéo (X min) » | somme des `duration_minutes` des leçons |
| Catégorie | badge, onglets de filtre | `academy_category` : `ecomfy`, `facebook`, `sales` |
| Niveau | texte vert de la carte | `level` : Débutant, Intermédiaire, Avancé, Tous niveaux |
| Mots-clés | étiquettes #…, recherche | `tags` |
| « Ce que vous allez apprendre » | bloc recommandé, lecteur | `key_points` (2 à 6 points) |
| Bouton d'action | bloc recommandé, lecteur | `action_label` + `action_route` choisie dans une liste fermée de pages Ecomfy |
| Mise en avant | « Tutoriel Officiel Recommandé » | `is_featured` (un seul à la fois, index unique) |
| Ordre | ordre des cartes | `sort_order` |
| Statut | carte grise / carte complète | `academy_status` : `draft`, `coming_soon`, `published` |
| Accès | — | `price` (0 = gratuit), `included_in_premium` |

Calculés : « X Vidéos Pro » (publiés), « Toutes les Vidéos (X) » (publiés + bientôt), « Votre Progression » et badge « Vu » (par compte, en base).
Restent fixes : titre et sous-titre du bandeau, carte « Pratique & Concret », bandeau du bas, bouton Espace Étudiant. Le prix du Pass vient toujours de `subscription_plans`.

**Formation à plusieurs leçons** : même carte ; « Voir » mène à la formation dans l'Espace Étudiant ; « X leçons » remplace « Vidéo ». **Tutoriel (une leçon)** : « Voir » ouvre le lecteur actuel.

**Contenu payant sans accès** : la carte reste visible ; le lien vidéo n'est jamais envoyé au navigateur ; « Voir » mène à l'achat, avec la mention « Inclus dans le Pass Premium » si c'est le cas.

## Lots

### Lot 1 : droits de création
Migration `20261210100000_academy_authoring_rights.sql` :
- fonction `can_author_courses(uid)` : vrai pour `founder` et `co_founder`. **Ouvrir plus tard = modifier cette seule fonction** (et ajouter une validation avant publication).
- `courses` : création réservée à `can_author_courses` ; modification et suppression pour les fondateurs / co-fondateurs (toutes les formations, pour qu'un co-fondateur puisse reprendre le travail du fondateur) et pour le propriétaire s'il est auteur.
- `course_modules`, `module_contents` : mêmes règles, par la formation parente.
- Front : le menu « Mes Formations » est supprimé ; ses fonctions sont dans le tableau de bord fondateur, onglet « Académie » (`/courses-manager` y redirige) ; le bouton « Créer une formation » de l'accueil mène à l'Académie.

### Lot 2 : modèle et reprise des 9 vidéos
Migration `20261210110000_academy_unified_model.sql` :
- colonnes de vitrine sur `courses` (tableau ci-dessus) + `academy_key` (identifiant stable, unique) ; `is_published` reste la vérité pour les règles existantes et suit `academy_status` (déclencheur) ;
- fonction `academy_has_access(course_id, uid)` : auteur, ou gratuit, ou `student_access` actif, ou (`included_in_premium` et abonnement `premium_academy_pro` actif, `end_date` future) ;
- lecture des modules et contenus élargie à `academy_has_access` (les règles actuelles par `student_access` restent) ;
- fonction `academy_catalog()` : publiés + bientôt, champs de vitrine, nombre de leçons, durée, `has_access`, `completed`, et le lien vidéo **seulement si accès** ;
- fonction `academy_mark_lesson(content_id, done)` : progression en base, refusée sans accès ;
- reprise des 9 vidéos (2 publiées, 7 « bientôt »), propriétaire = premier fondateur ; idempotente par `academy_key`.

### Lot 3 : écran de création fondateur
Onglet « Académie » dans `src/pages/FounderDashboard.tsx` : liste avec ordre, statut, mise en avant ; formulaire avec tous les champs et **aperçu en direct** de la carte et du bloc recommandé (mêmes composants que la page). Leçons d'un tutoriel saisies dans le formulaire ; formation à plusieurs modules : éditeur de modules existant.

### Lot 4 : affichage
`/academy` lit `academy_catalog()` ; composants de carte, bloc recommandé et lecteur extraits tels quels (aucun changement visuel). `/student` montre les contenus de l'Académie accessibles. Progression en base (l'ancienne progression locale est abandonnée : 2 vidéos).

### Lot 5 : achat et Pass Premium
Décision du 10/12 : achat à l'unité **automatique par Ecomfy Pay** (circuit de paiement plateforme, GeniusPay), et **paiement manuel saisi par le fondateur**. Abonné Premium : accès direct sans inscription.

## Tests et recette
- Chaque migration : base jetable (rejeu `scripts/replay-migrations.sh`) + tests SQL des droits (fondateur, co-fondateur, marchand, anonyme, abonné Premium, acheteur).
- Puis dev, recette Chrome **par les menus** : avant/après de `/academy` sur ordinateur et mobile, identique.
- Prod : migrations **avant** le front, avec le feu vert de l'utilisateur. Aucun commit sans accord.

## Avancement

- [x] **Lot 1** (10/12) : `20261210100000_academy_authoring_rights.sql` ; test `supabase/tests/academy_authoring_rights.sql` **41/41** (base jetable, 319 migrations rejouées). Front : `src/lib/courseRights.ts`, menu « Mes Formations » réservé aux auteurs, `/courses-manager` affiche « Création réservée pour le moment », bouton de l'accueil → « Découvrir l'Académie ».
- [x] **Lot 2** (10/12) : `20261210110000_academy_unified_model.sql` (+ refus de supprimer un contenu qui a des inscriptions, en base) ; test `supabase/tests/academy_unified_model.sql` **54/54** ; migration rejouée deux fois sans doublon.
- [x] **Lot 3** (10/12) : onglet « Académie » du tableau de bord fondateur (`src/components/founder/FounderAcademyPanel.tsx`, `src/lib/academyAdmin.ts`) : liste, ordre (flèches), mise en avant, suppression, éditeur avec aperçu en direct. Dans « Mes Formations », un contenu d'Académie garde Modules et Élèves ; publication et réglages passent par l'onglet Académie.
- [x] **Lot 4** (10/12) : `/academy` lit `academy_catalog()` (`src/lib/academyCatalog.ts`) ; carte et bloc recommandé extraits dans `src/components/academy/AcademyCards.tsx` (même rendu, partagé avec l'aperçu) ; progression en base. Tests unitaires 22/22.
- [x] **Lot 5** (10/12) : achat par Ecomfy Pay et paiement manuel, détail ci-dessous. Testé sur base jetable ; migration et 7 fonctions sur la dev (11/12), recette du paiement manuel faite ; achat en ligne testé en sandbox avec un compte marchand (11/12) ; prod à faire.
- [x] **Dev** (10/12) : les deux migrations appliquées ; recette Chrome par les menus (ordinateur, tablette 820/1024 px, mobile 390 px). Données de test supprimées. Rien n'est commité ; prod à faire.
- [x] **Pagination** (10/12) : `/academy` 9 par page (`academy_catalog` filtre, recherche et découpe côté serveur ; `academy_overview` pour les compteurs ; `academy_move` pour l'ordre) ; liste fondateur 10 par page avec recherche.
- [x] **Fusion de « Mes Formations »** (10/12, demande de l'utilisateur) : une seule liste dans l'onglet Académie (vitrine puis formations « Hors vitrine »), chaque ligne ouvre « Leçons et élèves » ; description courte, devise et lien WhatsApp passés dans l'éditeur. Enregistrer une ancienne formation l'ajoute à la vitrine selon son statut.
- [x] **Écran Leçons refait** (10/12) : modules repliables, ordre, interrupteur « Visible », fenêtres d'édition, état vide. Plus de durée ni d'aperçu gratuit saisis sur le module (le prix est celui de la formation ; l'aperçu reste coupable s'il était actif). « Obligatoire » porte sur la formation (progression et certificat).
- [x] Menu latéral : l'entrée active est de nouveau surlignée (défaut antérieur).

### Lot 5 : ce qui est fait
Migration `20261210120000_academy_course_payments.sql`, test `supabase/tests/academy_course_payments.sql` **36/36** (base jetable).

- **Vendu en ligne** : formations d'Académie ou d'un fondateur / co-fondateur, publiées, en FCFA, 200 minimum. Le prix est relu en base (`course_checkout_info`) ; le montant envoyé par le navigateur est seulement comparé. Pas de code promo.
- **Parcours** : `/enroll/:id` → `process-payment` (type `course_purchase`) → page GeniusPay → `/payment-success`. L'accès est ouvert par `apply_course_purchase` (webhook, `verify-payment`, réconciliation), une seule fois par paiement. Remboursement : `reverse_course_purchase`. Pas de commission d'affiliation (types éligibles inchangés).
- **Paiement manuel** : onglet Élèves, « Enregistrer un paiement manuel » (moyen, montant, référence, ou « Offert »). La liste des élèves affiche le règlement, avec recherche et pagination par 10.
- **Droits** : le co-fondateur voit et gère les élèves de toutes les formations. Correctif : un visiteur pouvait créer une inscription déjà « payée ».
- **Lecteur** (`/student/course/:id`) et certificat : ouverts aussi aux formations gratuites ou incluses dans le Pass Premium.

Restes connus :
- les formations en EUR / USD et les anciennes formations d'un tiers gardent l'ancien formulaire avec preuve, sans écran pour créer les liens de paiement ;
- ~~`/student` ne montrait que les formations achetées~~ : depuis le 11/12, les formations gratuites ou Pass Premium **commencées** s'ajoutent à « Mes Formations », avec une étiquette (Acquise, Gratuite, Pass Premium, Accès équipe) et 9 cartes par page ;
- un achat par un compte créé au téléphone (sans e-mail) ouvre l'accès, mais l'inscription porte une adresse fictive `…@sans-email.invalid`.

Prod, dans l'ordre : les trois migrations `2026121010…12…`, puis les fonctions `process-payment`, `geniuspay-webhook`, `verify-payment`, `reconcile-pending-payments`, `create-student-account`, `manage-student-access`, `generate-certificate`, puis le front.

### Section « Nos formations » (11/12)
La vitrine `/academy` a deux listes paginées : « Nos formations » (payantes ou à plusieurs leçons, prix sur la carte) puis les tutoriels. Migration `20261211100000_academy_catalog_kind.sql` (paramètre `p_kind`), sur la dev. Prod : cette migration après les trois autres, **avant** le front.
