# Annonces du fondateur (bandeau) — 14/12/2026

Bandeau affiché en haut de l'app à tous les utilisateurs **connectés** (pas aux visiteurs), géré depuis
Espace fondateur → onglet **Annonces**.

## Contenu
- Migration `20261214100000_announcements.sql` : table `announcements` (RLS : lecture des annonces actives pour
  les connectés, tout pour fondateurs/co-fondateurs ; `anon` n'a aucun droit).
- Front : `AnnouncementBanner` (monté dans `ProtectedRoute`), `FounderAnnouncementsPanel`, `src/lib/announcements.ts`.
- Secours : `public/announcement.json`, lu **seulement si la base ne répond pas** (panne Supabase).

## Déploiement
1. Appliquer la migration (dev, puis prod) **avant** le front.
2. Déployer le front (procédure VPS habituelle, `dist-new` puis échange).
3. Vérifier que `announcement.json` n'est pas mis en cache : `curl -sI https://<domaine>/announcement.json`
   doit montrer `Cache-Control: no-cache, no-store…` (règle ajoutée dans `deploy/apache-test.htaccess` ; à reporter dans le
   `.htaccess` de prod s'il est distinct).

## Utiliser le fichier de secours en cas de panne Supabase
Éditer `announcement.json` dans le DocumentRoot du VPS (sans rebuild), mettre `"active": true`, adapter `title` / `message`.
Les utilisateurs le voient à leur prochain rafraîchissement (au plus 5 min). Remettre `"active": false` ensuite.
Champs : `kind` (info, maintenance, incident, success), `link_url` (http/https), `event_start`/`event_end`/`show_until`
(dates ISO, ex. `2026-12-15T14:15:00Z`), `dismissible`.

## Limites connues
- Si la base répond mais est vide, le fichier de secours n'est pas lu (volontaire, pour ne pas afficher une vieille annonce).
- Titre et message sont dans une seule langue (pas de traduction par annonce).
- Migration appliquée sur la dev (14/12) et recette Chrome faite : création, aperçu, priorité de l'incident, compteur, fermeture mémorisée,
  arrêt, suppression, bandeau de secours. Non testé : une vraie panne Supabase (simulée seulement) et le rejeu de la migration sur base
  jetable (Docker absent sur le poste).
- Un utilisateur déjà connecté voit une nouvelle annonce au prochain rechargement, au retour sur l'onglet, ou au bout de 5 minutes.
