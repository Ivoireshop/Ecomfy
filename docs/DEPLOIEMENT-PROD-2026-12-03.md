# Déploiement en production du 03/12/2026 : Livraison réseau, pagination, Studio IA

**Projet de production :** `yfggrceynzcwklbxhgix` · **Site :** https://ecomfy.cloud
**Front :** `origin/main` à `9e8bd21` (PR #15, fusionnée le 03/12). **Dernière mise à jour de ce document :** 04/12/2026.

## 1. État

| Élément | État |
|---|---|
| 23 migrations Livraison réseau et pagination | appliquées et inscrites (03/12) |
| Fonctions `send-transactional-email`, `send-delivery-notification-emails` | déployées (03/12) |
| Front | en ligne (03/12) |
| CI | verte |
| Recette par les menus | validée |
| Migration Studio IA `20261103100000` | appliquée et inscrite (04/12) |
| Correctif de génération d'images (`a7304aa`) | commité, **à déployer et à tester** |

## 2. Méthode

Les migrations ont été appliquées **une par une** dans l'éditeur SQL, avec inscription dans `supabase_migrations.schema_migrations` et contrôle après chaque étape. `supabase db push` n'est jamais utilisé. Les migrations sont passées avant le front.

## 3. Migrations du 03/12

| Lot | Versions |
|---|---|
| Livraison réseau | `20261118100000` (appliquée seule : nouvelles valeurs d'enum), `20261118110000`, `20261118120000`, `20261119100000`, `20261119110000`, `20261119120000`, `20261119130000`, `20261120100000`, `20261120110000`, `20261120120000`, `20261121100000`, `20261121110000` |
| E-mail des notifications de livraison | `20261121120000` |
| Pagination, circuit de livraison unique, revenus | `20261126100000`, `20261126110000`, `20261126120000`, `20261126130000`, `20261127100000`, `20261127110000`, `20261127120000`, `20261127130000`, `20261127140000`, `20261127150000` |

`20261118130000` (retraits manuels) était déjà en production.

Contrôle final : 23 versions inscrites, aucun écart de revenus.

### Revenus des boutiques recalculés

`20261127120000` exclut les commandes annulées du total des ventes. La migration a d'abord été essayée dans une transaction volontairement annulée, puis appliquée. **4 boutiques** modifiées, écart total **-291 600**.

## 4. Fonctions et e-mails

- `CRON_SECRET` présent. `EMAIL_MODE` absent : les e-mails partent **réellement**.
- Tâche `delivery-notification-emails` toutes les 2 minutes.
- Contrôle environ 30 minutes après la mise en ligne : 15 commandes sur une heure, aucun échec de la tâche, file d'envoi vide. **Aucun e-mail réel de livraison n'a encore été observé.**

## 5. Boutiques

Référence avant et après les migrations : 66 actives, 1 `locked`, 1 `final_suspension`. Aucune boutique supplémentaire restreinte.

## 6. Studio IA (04/12)

### 6.1 Migration manquante

`20261103100000` était dans `main` mais n'avait jamais été appliquée : aucun de ses objets n'existait. Les fonctions IA en production dataient du 12/11 et ont besoin de ces objets ; les générations étaient donc très probablement refusées depuis cette date (déduit des dates et du code, non observé). La migration a été appliquée le 04/12. Contrôle : inscrite, table `ai_generation_log`, 5 fonctions SQL, vue `ai_generation_cost_daily`, tâche `expire-stale-studio-generations`.

### 6.2 Génération d'images en échec

Après la migration, deux essais ont échoué. Journal de `generate-ai-image` :

```
generations:model_unavailable > generations:timeout > generations:timeout
```

Le suivi et le remboursement du crédit ont fonctionné.

Correctif (`a7304aa`) :

| Réglage | Avant | Après |
|---|---|---|
| Premier modèle | `gpt-image-1` | `gpt-image-2` |
| Qualité | haute | moyenne |
| Délai d'un appel | 90 s | 125 s au plus, budget total 130 s |
| Après un délai dépassé | nouvel essai | arrêt, crédit rendu |

Tests du Studio IA : 26 réussis. Aucun appel réel à OpenAI avec ce correctif.

Déploiement :

```powershell
npx supabase functions deploy generate-ai-image generate-ad-visual --use-api --project-ref yfggrceynzcwklbxhgix
```

Contrôle après une génération sans photo, puis une avec photo de référence :

```sql
select created_at, feature, status, model, attempts, estimated_cost_usd, duration_ms, error_code
from public.ai_generation_log order by created_at desc limit 5;
```

Attendu : `succeeded`, `gpt-image-2`, 1 appel. Le coût estimé d'un appel abandonné par délai dépassé n'est pas compté dans le journal : se référer à la facturation OpenAI.

## 7. Décisions

- **Premium livraison :** 3 250 XOF par mois, validé.
- **Facturation par seuil :** non déployée. Elle entrerait en collision avec la commission cumulée. `VITE_BILLING_INVOICES` doit rester vide et ses 6 migrations ne doivent pas être appliquées (`20260909100000`, `20260911120000`, `20260912000000`, `20261022150000`, `20261023140000`, `20261023150000`).

## 8. Reste à faire

1. Déployer `a7304aa`, puis tester la génération d'images avec et sans photo.
2. Tester une génération vidéo (3 crédits après l'essai gratuit).
3. Vérifier la réception d'un premier e-mail réel de livraison.

## 9. Retour arrière

- **Front :** repromouvoir le déploiement précédent dans Vercel. Limite : depuis `20261118110000`, l'ancien front ne peut plus créer de course de livraison (écriture directe refusée par la base).
- **E-mails :** `select cron.unschedule('delivery-notification-emails');`
- **Studio IA :** redéployer la version précédente des deux fonctions.
- **Migrations :** pas de retour automatique ; voir [PROCEDURE-ROLLBACK-2026-10.md](PROCEDURE-ROLLBACK-2026-10.md).
