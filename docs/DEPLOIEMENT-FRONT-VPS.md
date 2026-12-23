# Déploiement du front de production (VPS)

> **Mise à jour du 23/12/2026 :** le projet Supabase cloud `yfggrceynzcwklbxhgix` est arrêté définitivement. La prod utilise le Supabase auto-hébergé `https://supabase.ecomfy.cloud`. Le build refuse toute autre `VITE_SUPABASE_URL` ([vite.config.ts](../vite.config.ts)). Les mentions du cloud ci-dessous (éditeur SQL, `--project-ref`) sont périmées.

**Depuis le 14/12/2026, le front de production n'est plus sur Vercel.** Il est servi par Apache sur le VPS ; Supabase reste en cloud (`yfggrceynzcwklbxhgix`). Les guides plus anciens qui parlent de Vercel (« fusion = déploiement », *Instant Rollback*, variables Vercel) sont périmés pour cette partie ; le reste de leur contenu (migrations, fonctions) reste valable.

## 1. Où et comment

| Élément | Valeur |
|---|---|
| Dossier du dépôt | `/var/www/ecomfy.cloud` (branche `main`) |
| Dossier servi | `/var/www/ecomfy.cloud/dist/` (vhost `ecomfy.cloud-le-ssl.conf`) |
| En-têtes, CSP, fallback SPA, cache | `dist/.htaccess`, issu de [`public/.htaccess`](../public/.htaccess) au build |
| Variables de build | `.env` du VPS (non versionné) : `VITE_SUPABASE_URL=https://supabase.ecomfy.cloud` et `VITE_SUPABASE_PUBLISHABLE_KEY` = `ANON_KEY` du `.env` de la pile (`/opt/supabase/.env`) |
| Propriétaire des fichiers | `www-data` |

`vercel.json` n'est plus utilisé en production. Toute modification de CSP ou d'en-tête se fait dans `public/.htaccess`.

## 2. Ordre de principe (inchangé)

**Base, puis Edge Functions, puis front.** Chaque migration est écrite pour que l'ancien front continue de marcher sur la nouvelle base ; l'inverse n'est pas garanti. Jamais `supabase db push` ; migrations une par une dans l'éditeur SQL de la prod ; `--project-ref yfggrceynzcwklbxhgix --use-api` pour les fonctions (le CLI du dépôt est lié à la dev).

## 3. Mise en ligne du front

1. Fusionner la PR `jeanmarc` → `main` sur GitHub. Noter le commit de `main` d'avant (point de retour).
2. Sur le VPS :

```bash
cd /var/www/ecomfy.cloud
git pull origin main
git log --oneline -1
grep -E "VITE_SUPABASE_URL|VITE_SUPABASE_PROJECT_ID" .env      # doit afficher https://supabase.ecomfy.cloud
npm ci
npm run build -- --outDir dist-new 2>&1 | tail -15              # construit à côté : le site reste intact
diff dist/.htaccess dist-new/.htaccess                          # aucune perte de réglage propre à la prod
chown -R www-data:www-data dist-new
mv dist dist-old-$(date +%Y%m%d-%H%M) && mv dist-new dist                   # échange en une seconde
curl -s https://ecomfy.cloud/ | grep -o 'assets/index-[^"]*\.js' | head -1
```

Le bundle servi doit changer et exister dans `dist/assets`. `npm run build:vps` est réservé au site de test et refuse la prod.

### Premier `git pull` après une copie de fichiers

Si `git pull` refuse (« dubious ownership » ou « local changes would be overwritten ») :

```bash
git config --global --add safe.directory /var/www/ecomfy.cloud
git config core.fileMode false          # des modes de fichiers divergent, sans contenu modifié
git -c core.fileMode=false diff --stat <ancien-commit-de-main> | tail -2   # doit être vide avant d'écraser quoi que ce soit
```

Ne jamais `git reset --hard` ni `git checkout .` avant d'avoir vérifié ce diff.

## 4. Retour arrière du front

```bash
cd /var/www/ecomfy.cloud
mv dist dist-ko && mv dist-old-AAAAMMJJ-HHMM dist
```

Effet immédiat, sans reconstruction. Le service worker est servi en `no-cache` : les navigateurs récupèrent l'ancien build au prochain chargement. Garder `dist-old-*` jusqu'à la fin de la recette, puis le supprimer. La base ne revient pas avec le front : voir [`PROCEDURE-ROLLBACK-2026-10.md`](PROCEDURE-ROLLBACK-2026-10.md) (migrations et fonctions).

## 5. Recette après mise en ligne

En navigation privée ou après Ctrl+Maj+R (service worker) : accueil, une URL profonde rechargée (pas de 404), vitrine d'une boutique, checkout, tableau de bord. Surveiller 30 minutes les paiements en échec et les erreurs de console.

## 6. Variables et CSP

- Les variables `VITE_*` se changent dans le `.env` du VPS, puis on reconstruit (pas de redéploiement Vercel).
- Un nouveau domaine appelé par le navigateur s'ajoute à `connect-src` de `public/.htaccess` (ex. `https://open.er-api.com` pour les devises), puis build et échange.
- Origines autorisées côté fonctions (CORS) : secret `ALLOWED_ORIGINS` ; il n'y a plus d'adresse `*.vercel.app` à y mettre.

Premier déploiement par cette voie (14/12/2026) : 7 migrations, 10 fonctions, PR #17, `main` = `d1b0af9c`.
