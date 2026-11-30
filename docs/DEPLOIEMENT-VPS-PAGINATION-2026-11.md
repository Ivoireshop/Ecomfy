# Déploiement sur le VPS de test : pagination côté serveur

Rédigé le 27/11/2026. Cible : `https://test.ecomfy.cloud` et `https://supabase.ecomfy.cloud`. La production n'est pas touchée.
Le fonctionnement du VPS est décrit dans [TEST-VPS-SELFHOSTED.md](TEST-VPS-SELFHOSTED.md).

## 1. Ce qui est déployé

| Élément | Contenu |
|---|---|
| Base | 10 migrations, `20261126100000` à `20261127150000` |
| Edge Functions | 1 fonction : `send-delivery-notification-emails` (retrait d'un compteur inutilisé) |
| Front | listes paginées par le serveur, onglets Commandes/Livraisons, vue en liste des commandes, correctifs d'affichage |
| Configuration | rien à ajouter. Ne pas poser `VITE_BILLING_INVOICES` : la facturation par seuil est absente du VPS |
| Dépendances | `package.json` inchangé depuis la mise en place du VPS |

Deux migrations changent un comportement :

- **`20261127120000`** : le revenu d'une boutique (`shops.total_sales`) n'inclut plus les commandes annulées ni retournées. Les montants existants sont recalculés à l'application.
- **`20261126120000`** : une commande ne peut plus être confiée à la fois à une structure de livraison et à une livraison « Expédier ».

**Ordre : sauvegarde, migrations, fonction, front.**

Répétition faite le 27/11 sur une base jetable sans les migrations écartées du VPS : `apply-migrations-vps.sh` a proposé exactement ces 10 fichiers, les a appliqués sans erreur, puis n'avait plus rien à appliquer. Les tests SQL des 10 migrations passent (232 cas). Le VPS lui-même n'a pas été consulté.

## 2. Sur le poste Windows : envoyer le code

La branche `test/vps-selfhosted` est en retard sur `jeanmarc`, sans commit propre : une avance rapide suffit.

```bash
git fetch origin
git log --oneline jeanmarc..origin/test/vps-selfhosted   # doit être vide
git push origin jeanmarc:test/vps-selfhosted             # sans --force
git fetch . jeanmarc:test/vps-selfhosted                 # aligne la branche locale
```

Si la deuxième commande affiche des commits, s'arrêter : la branche du VPS contient du travail absent de `jeanmarc`.

Si Vercel construit des aperçus pour chaque branche poussée, ce push en créera un. Ne pas l'utiliser pour la recette.

## 3. Sur le VPS : sauvegarder

Toutes les commandes des sections 3 à 7 se lancent dans la même session SSH.

```bash
cd /var/www/test.ecomfy.cloud
db() { docker exec -i supabase-db sh -c 'PGPASSWORD="${PGPASSWORD:-$POSTGRES_PASSWORD}" exec psql -h localhost -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"' sh "$@"; }
SAUVE=/root/avant-pagination-$(date +%Y%m%d-%H%M); mkdir -m 700 "$SAUVE"

git status --short                              # attendu : rien
git log -1 --oneline | tee "$SAUVE/commit.txt"  # version actuelle
cp -a dist-vps "$SAUVE/dist-vps"

# Schéma et données public
docker exec supabase-db sh -c 'PGPASSWORD="${PGPASSWORD:-$POSTGRES_PASSWORD}" pg_dump -h localhost -U postgres -d postgres -n public -Fc' > "$SAUVE/public.dump"
# Revenus avant recalcul
db -c "copy (select id, total_sales from public.shops order by id) to stdout with csv header" > "$SAUVE/revenus.csv"

ls -lh "$SAUVE"                                 # public.dump et revenus.csv ne doivent pas être vides
```

La sauvegarde contient les données des clients : la garder dans `/root` et la supprimer après la recette.

## 4. Migrations

### 4.1 Récupérer le code et lister

```bash
git pull origin test/vps-selfhosted
bash deploy/apply-migrations-vps.sh
```

Attendu : **10 à appliquer, 8 écartée(s)**.

```
20261126100000_founder_search_shops.sql
20261126110000_founder_affiliates_withdrawals_paging.sql
20261126120000_delivery_single_circuit.sql
20261126130000_delivery_affiliate_summaries.sql
20261127100000_shop_products_page.sql
20261127110000_shop_orders_overview.sql
20261127120000_shop_sales_exclude_cancelled.sql
20261127130000_shop_orders_statistics.sql
20261127140000_shop_orders_page.sql
20261127150000_shop_loyal_customers.sql
```

**Si la liste diffère, ne pas appliquer.** Plus de fichiers signifie en général qu'un miroir a été refait sans l'étape `--mark-applied` ([TEST-VPS-SELFHOSTED.md §5.2](TEST-VPS-SELFHOSTED.md)).

### 4.2 Mesurer l'effet sur les revenus (lecture seule)

```bash
db <<'SQL'
select count(*) as boutiques_corrigees, coalesce(sum(s.total_sales - v.t), 0) as montant_retire
  from public.shops s
 cross join lateral (select coalesce(sum(total), 0) as t from public.orders
                      where shop_id = s.id and order_status is distinct from 'cancelled'
                        and order_status is distinct from 'returned') v
 where s.total_sales is distinct from v.t;
SQL
```

Noter le résultat.

### 4.3 Appliquer

```bash
bash deploy/apply-migrations-vps.sh --apply   # attendu : « Terminé : 10 migration(s) appliquée(s). »
db -c "notify pgrst, 'reload schema'"
```

Chaque fichier passe dans une transaction. En cas d'échec, le script s'arrête : le fichier en erreur n'est pas appliqué, les précédents le restent. Ne pas déployer le front ; relever le message.

### 4.4 Contrôler

```bash
db <<'SQL'
select 'fonctions (attendu 21)' as controle, count(distinct proname) from pg_proc
 where pronamespace = 'public'::regnamespace and proname in (
  'founder_search_shops','founder_affiliate_list','founder_affiliate_overview','founder_list_withdrawals',
  'guard_order_single_delivery_circuit','auto_transfer_order_to_delivery','delivery_company_overview','affiliate_summary',
  'normalize_product_label','legacy_summary_labels','shop_product_order_counts','shop_products_page',
  'shop_orders_overview','shop_sales_total','shops_set_total_sales','shop_order_rows','shop_order_statistics',
  'shop_finance_daily','shop_cashed_orders','shop_orders_page','shop_loyal_customers')
union all
select 'déclencheurs (attendu 3)', count(*) from pg_trigger
 where not tgisinternal and tgname in ('trg_single_delivery_circuit','zz_shops_set_total_sales')
union all
select 'revenus encore faux (attendu 0)', count(*) from public.shops s
 where s.total_sales is distinct from public.shop_sales_total(s.id);
SQL
```

## 5. Edge Function

```bash
cp -a supabase/functions/send-delivery-notification-emails/. /opt/supabase/volumes/functions/send-delivery-notification-emails/
```

Aucun redémarrage n'est nécessaire.

## 6. Front

Le build vide `dist-vps/` : le site de test est indisponible pendant sa durée.

```bash
npm ci
npm run build:vps
cp deploy/apache-test.htaccess dist-vps/.htaccess
```

Si le build échoue, remettre l'ancien front (§8) avant de chercher la cause.

```bash
curl -sI https://test.ecomfy.cloud/ | grep -iE "content-security|cache-control|x-robots"
curl -sI https://test.ecomfy.cloud/dashboard | head -1                              # 200
curl -s https://test.ecomfy.cloud/manifest.webmanifest | grep -c '154x154'          # 2
ANON=$(grep '^ANON_KEY=' /opt/supabase/.env | cut -d= -f2-)
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://supabase.ecomfy.cloud/rest/v1/rpc/shop_orders_page \
  -H "apikey: $ANON" -H "Content-Type: application/json" -d '{"_shop_id":"00000000-0000-0000-0000-000000000000"}'
```

La dernière commande doit répondre **401** (fonction connue, refusée sans connexion). Un **404** indique que PostgREST n'a pas relu le schéma : `docker compose -f /opt/supabase/docker-compose.yml restart rest`.

## 7. Recette dans le navigateur

Recharger deux fois (service worker). Vérifier le bandeau **MODE TEST**. Naviguer par les menus. Utiliser des comptes de l'équipe ([TEST-VPS-SELFHOSTED.md §7.2](TEST-VPS-SELFHOSTED.md)).

| # | Écran | À vérifier |
|---|---|---|
| 1 | Fondateur : Utilisateurs, Boutiques, Affiliés, Retraits, KYC | page 2, recherche, totaux |
| 2 | Mes boutiques | revenu égal au « cumul depuis le début » du tableau de bord de la boutique |
| 3 | Boutique : tableau de bord | indicateurs, commandes récentes, nombre de non lues |
| 4 | Commandes | pages, recherche, filtres de livraison, vue cartes et vue liste, export Excel, impression |
| 5 | Statistiques et Finances | chaque période, export |
| 6 | Produits | pages, recherche |
| 7 | Clients Fidèles | indicateurs, niveaux, recherche, export CSV |
| 8 | Avis, Codes promo, Paniers abandonnés, Facturation | pages et états vides |
| 9 | Livraison (structure) et Affiliation | listes et totaux |
| 10 | Livraison d'une commande | une commande confiée à une structure ne peut pas être « Expédiée », et inversement |

Parcours jamais vérifiés dans un navigateur, à faire ici :

- sur un vrai téléphone ;
- avec une boutique restreinte ;
- avec un collaborateur (droit « voir les commandes », puis sans) ;
- arrivée d'une commande en temps réel pendant que la liste est ouverte ;
- création et suppression d'un produit.

## 8. Retour en arrière

### Front seul (cas normal)

L'ancien front fonctionne avec la nouvelle base : les migrations ajoutent des fonctions, et la file des retraits accepte toujours ses anciens paramètres.

```bash
cd /var/www/test.ecomfy.cloud
mv dist-vps "$SAUVE/dist-vps-nouveau"
cp -a "$SAUVE/dist-vps" dist-vps
```

Dans une nouvelle session, redéfinir `SAUVE` avec le chemin du dossier créé au §3.

### Les deux comportements modifiés

Seulement si l'un d'eux pose problème.

Revenus : retirer le déclencheur, puis restaurer les montants enregistrés.

```bash
db -c "drop trigger if exists zz_shops_set_total_sales on public.shops"
docker cp "$SAUVE/revenus.csv" supabase-db:/tmp/revenus.csv
db <<'SQL'
begin;
create temp table avant (id uuid, total_sales numeric) on commit drop;
\copy avant from '/tmp/revenus.csv' with csv header
update public.shops s set total_sales = a.total_sales from avant a
 where a.id = s.id and s.total_sales is distinct from a.total_sales;
commit;
SQL
docker exec supabase-db rm -f /tmp/revenus.csv
```

Circuit de livraison unique : retirer la garde.

```bash
db -c "drop trigger if exists trg_single_delivery_circuit on public.order_deliveries; drop trigger if exists trg_single_delivery_circuit on public.delivery_dispatches;"
```

Après un retrait, la version reste inscrite dans l'historique : le script ne la rejouera pas. Pour la remettre, relancer son fichier avec `db -1 < supabase/migrations/<fichier>`.

La restauration complète depuis `public.dump` écrase la base et n'a jamais été répétée sur ce VPS : ne l'envisager qu'en dernier recours, ou refaire un miroir de la prod.

## 9. Après la recette

```bash
rm -rf "$SAUVE"   # contient des données clients
```

Noter dans [TEST-VPS-SELFHOSTED.md](TEST-VPS-SELFHOSTED.md) la date du déploiement et le nouvel état de la base.
