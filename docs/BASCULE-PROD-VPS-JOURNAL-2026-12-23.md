# Journal de la bascule de la prod sur le VPS (23/12/2026)

Ce journal raconte la bascule réelle du 23/12/2026 : ce qui a été fait, les problèmes rencontrés et leur solution, puis ce qui reste à faire. Le plan de départ est dans [BASCULE-PROD-VPS.md](BASCULE-PROD-VPS.md). La procédure du front est dans [DEPLOIEMENT-FRONT-VPS.md](DEPLOIEMENT-FRONT-VPS.md).

## 1. Contexte et décisions

Le 23/12, le projet Supabase cloud `yfggrceynzcwklbxhgix` a été arrêté. L'arrêt est **définitif** : aucun retour au cloud n'est prévu.

Décisions prises :

- **Serveur :** la pile Supabase de test du VPS (`supabase.ecomfy.cloud`, 78.24.248.64) devient la prod. L'environnement de test disparaît.
- **Données :** le dump fourni par Supabase à 10:37 UTC est plus récent de 3 h que notre sauvegarde de 07:22. Cet écart contient +30 commandes, +4 paiements Ecomfy Pay, +1 règlement et +1 écriture de portefeuille.
- **Secrets, Storage et crons :** ils viennent de notre sauvegarde `backups/prod-20261223-072201`, dont toutes les étapes étaient OK.
- **Maintenance :** une page de maintenance reste en place sur `ecomfy.cloud` pendant la bascule.

## 2. Ce qui a été fait, dans l'ordre

| # | Étape | Outil | Résultat |
|---|---|---|---|
| 1 | Fusion : données du dump de 10:37, schéma, Storage, secrets et crons de notre sauvegarde | `scripts/restore/merge-cloud-dump.mjs` | `backups/prod-20261223-103751-fusion` : 214 tables, 10 comptes modifiés |
| 2 | Répétition de la restauration sur une base jetable locale | `scripts/restore-backup-to-vps.ps1 -Etape Base` | 0 erreur, 0 écart, dernière commande à 10:37:44 |
| 3 | Contrôle du Storage : zip Supabase comparé au manifeste de notre sauvegarde | diff | 722 fichiers identiques (chemins et tailles) |
| 4 | Page de maintenance installée | `deploy/maintenance/` | `curl` répond 503 ; ancien front gardé dans `dist-prod-20261223` |
| 5 | Front : le build de prod n'accepte plus que `https://supabase.ecomfy.cloud` | `vite.config.ts` | commit `7ac62446` ; fusionné sur `main` (PR #25) |
| 6 | Pile du VPS relancée (elle était arrêtée depuis le 17/12, voir §3.1) | docker | 11 services healthy |
| 7 | Étape Base sur le VPS, par tunnel SSH sur le port 54330 | `restore-backup-to-vps.ps1` | 214 tables, 0 écart, 1 erreur sans effet (§3.3) |
| 8 | Étape Storage | idem | 722 fichiers envoyés, 0 échec |
| 9 | Adresses du Storage réécrites dans la base : `yfggrceynzcwklbxhgix.supabase.co` remplacé par `supabase.ecomfy.cloud` | `deploy/vps-rewrite-storage-urls.sql` | 9 225 lignes sur 12 colonnes, 0 adresse restante |
| 10 | Lecture des réglages Auth du cloud, sans aucune valeur secrète | `secrets-restore.mjs auth-show` | voir §3.5 |
| 11 | GoTrue configuré pour la prod (détail en dessous) | `/opt/supabase/.env` et override | `/auth/v1/settings` : google true, email true |
| 12 | Étape Secrets : Vault (3 secrets), 12 crons actifs, `functions.env` | `restore-backup-to-vps.ps1 -Etape Secrets` | voir §3.6 et §3.7 |
| 13 | Code des Edge Functions copié depuis `main` (`9536e7cb`) dans `/opt/supabase/volumes/functions/` | scp | `get-vapid-key` 200 |
| 14 | Files pgmq manquantes créées | `pgmq.create` | 4 files ; `process-email-queue` réussit |
| 15 | Front construit avec le `.env` du VPS, puis échangé avec la maintenance | `npm run build -- --outDir dist-new` | `https://ecomfy.cloud` répond 200 |
| 16 | Webhook GeniusPay redirigé vers `https://supabase.ecomfy.cloud/functions/v1/...` | tableau de bord GeniusPay, fait par l'utilisateur | — |
| 17 | Recette Chrome par les menus : accueil, tableau de bord, « Mes boutiques », vitrine `boutique-test`, images et miniatures | Chrome | aucune erreur console |

Réglages GoTrue de l'étape 11 :

- `SITE_URL=https://ecomfy.cloud`
- `ADDITIONAL_REDIRECT_URLS` : `ecomfy.cloud` et `www.ecomfy.cloud`
- SMTP natif Hostinger : `smtp.hostinger.com:465`, expéditeur « Ecomfy support »
- Connexion Google

Les configurations d'avant la bascule sont gardées sur le VPS :

- dans `/opt/supabase` :
  - `.env.avant-prod-20261223`
  - `docker-compose.override.yml.avant-prod-20261223`
  - `volumes/functions/functions.env.avant-restauration`
- dans `/var/www/ecomfy.cloud` : `.env.avant-vps-20261223`

Comptes de lignes vérifiés après le dernier redémarrage :

| Table | Lignes |
|---|---|
| `orders` | 12 073 |
| `ecomfy_payments` | 299 |
| `wallet_ledger` | 79 |
| `auth.users` | 102 |
| `storage.objects` | 722 |

## 3. Problèmes rencontrés et solutions

### 3.1 La pile du VPS ne tournait plus depuis le 17/12

- **Symptôme :** Docker avait perdu la trace de ses conteneurs. `db`, `pooler`, `meta` et `imgproxy` tournaient en orphelins depuis 5 jours, et des états `runc` périmés empêchaient de les relancer.
- **Solution :**
  - Arrêter Postgres proprement avec `kill -INT` : il s'est arrêté en 2 s.
  - Arrêter `pooler`, `meta` et `imgproxy` avec `TERM`. `meta` a demandé un `KILL`.
  - Supprimer les états périmés dans :
    - `/run/docker/runtime-runc/moby`
    - `/run/containerd/runc/moby`
    - `/run/containerd/io.containerd.runtime.v2.task/moby`, avec `umount` du rootfs puis `rm --one-file-system`
  - Relancer avec `docker compose up`.
- **Leçon :** arrêter les conteneurs avant de toucher à leurs états.

### 3.2 Le port local 54322 était déjà pris

- **Symptôme :** le conteneur local `supabase_db_cotisation` occupait le port 54322. Une restauration sur ce port aurait écrit dans la base locale, pas sur le VPS.
- **Solution :** ouvrir le tunnel sur le port 54330. Avant toute écriture, vérifier la cible avec `inet_server_addr()` : la réponse attendue est `172.18.0.4` et Postgres 17.6.
- **Note :** sous Windows, `psql` ignore les options placées après l'URL. Écrire `psql -X -At -c "..." URL`.

### 3.3 Une erreur à l'étape Base

- **Symptôme :** la GoTrue du VPS n'a pas la colonne `client_auth_method` dans `auth.custom_oauth_providers`.
- **Effet :** aucun, la table est vide.

### 3.4 Storage : 503 « no healthy upstream »

- **Solution :** `docker restart supabase-envoy`.
- **Leçon :** c'est un piège connu après chaque recréation de conteneurs. Il faut redémarrer Envoy.

### 3.5 Les secrets SMTP et Google du cloud sont inutilisables

- **Symptôme :** dans la configuration Auth exportée du cloud, `smtp_pass` et le secret Google sont des empreintes de 64 caractères, pas les vraies valeurs. Le cloud avait aussi désactivé son hook d'e-mail Auth.
- **Solution :** l'utilisateur a saisi lui-même le mot de passe SMTP Hostinger et le secret Google. Les e-mails Auth passent par le SMTP natif de GoTrue.

### 3.6 Docker Compose interprète les `$` et rejette les espaces

- **Symptôme 1 :** `SMTP_PASS` contient un `$`, et Compose prenait la suite pour une variable.
  - **Solution :** mettre la valeur entre apostrophes. `docker compose config -q` répond alors OK.
- **Symptôme 2 :** `functions.env` ligne 9 : « key cannot contain a space ».
  - **Cause :** le cloud avait un secret nommé `Open ai api key`. Aucun code ne le lit.
  - **Solution :** supprimer la ligne. `functions.env` garde 12 variables.
- **Correction durable :** `secrets-restore.mjs edge-env` ignore désormais les noms invalides et écrit chaque valeur sous la forme `KEY='valeur'`. Ce format a été validé avec le vrai analyseur de `docker compose config`.

### 3.7 Vault : la clé de la file d'e-mails était celle du cloud

- **Solution :** remplacer `email_queue_service_role_key` par le `SERVICE_ROLE_KEY` du VPS, avec `psql -v k=...` puis `vault.update_secret`.

### 3.8 `process-email-queue` en échec

- **Symptôme :** `pgmq.q_auth_emails` n'existait pas.
- **Solution :** `pgmq.create` pour `auth_emails`, `auth_emails_dlq` et `transactional_emails_dlq`. Il y a maintenant 4 files, et la tâche réussit : 2 échecs avant la création, puis uniquement des succès.

### 3.9 La politique de redémarrage des Edge Functions revient à `no`

- **Cause :** la configuration de test met `restart: no` sur `supabase-edge-functions`.
- **Solution :** relancer `docker update --restart unless-stopped supabase-edge-functions` **après chaque recréation**. À corriger durablement dans l'override.

### 3.10 Le VPS a redémarré tout seul, avec des fichiers corrompus

C'est la 5e fois au moins, sans demande de notre part : 11/12, 16/12, 17/12, 23/12 à 14:17 et probablement vers 15:01. Après le redémarrage de 14:17 :

| Symptôme | Solution |
|---|---|
| Journal systemd illisible (« Structure needs cleaning ») | non réparé, à surveiller |
| Le fichier PID d'Apache contenait des octets aléatoires, et Apache refusait de démarrer (AH00058) | `rm` du fichier PID, puis `systemctl start apache2` |
| `meta.db` de containerd : « invalid database » | déplacé dans `meta.db.corrompu-20261223` ; dossier du snapshotter overlayfs renommé en `.ancien-20261223` |
| `/run/containerd/io.containerd.mount-manager.v1.bolt/mounts.db` corrompu aussi | 2 montages overlay périmés démontés, fichier déplacé dans `/root/mounts.db.corrompu-20261223` ; tous les plugins containerd repassés « ok » |
| Images perdues (le stockage d'images est le pilote containerd `overlayfs`) | `docker compose pull` (5,8 Go), puis `up --force-recreate` |

- **Cause :** inconnue. Elle est probablement chez l'hébergeur : conteneur LXC sur un zvol ZFS, et un `mysqld` étranger à Ecomfy tourne sur la machine.
- **Action :** ouvrir un ticket chez l'hébergeur. Garder en réserve un nouveau VPS (KVM, NVMe, 4 vCPU, 8 Go, 80 Go ou plus) : la même restauration s'y rejoue à partir de `backups/prod-20261223-103751-fusion`.

### 3.11 Disque bloqué après le redémarrage de 15:01

- **Symptômes :**
  - pression d'E/S d'environ 50 % ;
  - processus en état D sur `rq_qos_wait` ;
  - Apache ne répondait plus ;
  - `htop` plantait (« Segmentation fault »).
- **Cause :** plusieurs opérations lourdes cumulées : le `pull` de 5,8 Go et un `pg_dump` complet lancé pour contrôler l'intégrité de la base. Le disque est **plafonné à environ 103 Mo/s**.
- **Solution :** tuer le `pg_dump`, puis redémarrer le serveur (fait par l'utilisateur). Au repos, la pression est revenue à environ 0.
- **Leçon :** **ne jamais lancer de `pg_dump` complet en journée sur ce VPS.** Ce point fixe aussi les règles de la sauvegarde de nuit (§5).

### 3.12 Avertissements du build front sur le VPS

Le VPS a Node 26 au lieu de 22, et les scripts d'installation n'ont pas été exécutés. Aucun des deux n'a bloqué le build.

## 4. État en fin de journée

- **Prod :** `https://ecomfy.cloud` tourne avec Supabase `https://supabase.ecomfy.cloud`, sur le VPS.
- **Front, dans `/var/www/ecomfy.cloud`** :
  - `dist` : prod actuelle ;
  - `dist-maint` : page de maintenance ;
  - `dist-prod-20261223` : ancien front, construit pour le cloud.
- **Revenir à la maintenance :** `mv dist dist-ko && mv dist-maint dist`.
- **Sauvegardes de la bascule, sur le PC :**
  - `backups/prod-20261223-072201` : la nôtre ;
  - `backups/supabase_prod_backup` : celle de Supabase ;
  - `backups/prod-20261223-103751-fusion` : la sauvegarde restaurée.

## 5. Sauvegarde de nuit du VPS : à faire (on y reviendra)

**Il n'y a aujourd'hui AUCUNE sauvegarde de la prod.** Le cloud en faisait une par jour avec PITR. C'est le point le plus urgent.

### Contraintes établies le 23/12

- Disque plafonné à environ 103 Mo/s. Un `pg_dump` complet en journée a bloqué le serveur (§3.11). La sauvegarde doit donc tourner **la nuit**, en priorité basse (`nice` et `ionice -c3`).
- Le serveur lui-même n'est pas fiable (§3.10). La sauvegarde doit **sortir du VPS** : une copie restée sur le même disque ne protège de rien.
- Notre restauration existe et a fonctionné aujourd'hui : `restore-backup-to-vps.ps1` avec les étapes Base, Storage et Secrets. Le plus simple est de produire le **même format** (`db/data.sql`, `extras.json`, `secrets.enc`, `storage/manifest.json`), pour réutiliser ce script tel quel.
- `scripts/backup-prod.ps1` vise l'API du cloud (Management API, Storage par HTTP). Il faut l'adapter au VPS ou écrire une variante. Le Vault et les secrets se lisent maintenant directement sur le VPS : `.env`, `functions.env` et override.

### Pistes à trancher

1. **Base :** `pg_dump` lancé dans le conteneur `supabase-db`, vers 03:00, compressé, avec `nice` et `ionice`.
2. **Storage :** copie incrémentale (`rsync`) de `volumes/storage`. Seuls les fichiers nouveaux sont transférés.
3. **Secrets :** `.env`, `functions.env` et `docker-compose.override.yml`, chiffrés (même format `ECOMFY1` que `secrets.enc`).
4. **Destination hors serveur :** au choix :
   - tirage depuis le PC (scp ou rsync planifié) ;
   - stockage objet (rclone vers S3, Backblaze ou équivalent) ;
   - un 2e VPS.
5. **Rétention :** par exemple 7 jours, 4 semaines et 3 mois.
6. **Alerte en cas d'échec :** e-mail ou `app-health-monitor`.
7. **Test de restauration régulier** de la sauvegarde de nuit, avec `restore-backup-to-vps.ps1 -Repetition`.

## 6. Autres restes à faire

- Tests à faire par l'utilisateur :
  - un vrai e-mail : demande de réinitialisation de mot de passe, envoyée par Hostinger ;
  - un paiement réel de faible montant, passé à « payé » par le webhook ;
  - la connexion Google.
- Retirer Mailpit de `docker-compose.override.yml`, mettre `restart: unless-stopped` sur les Edge Functions (§3.9), puis lancer `bash deploy/vps-prod-check.sh`.
- Publier de nouvelles versions des apps mobiles. Les apps installées visent encore le cloud arrêté.
- Ouvrir un ticket chez l'hébergeur pour les redémarrages et les corruptions (§3.10).
- Plus tard, nettoyer :
  - `dist-maint` et `dist-prod-20261223` ;
  - les fichiers containerd `.corrompu-20261223` et `.ancien-20261223`.
