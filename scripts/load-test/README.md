# Test de charge du serveur de test (VPS M)

Mesure combien de fiches produit par seconde le VPS sert, pour vérifier les capacités estimées du rapport.

## Avant

- Personne n'utilise le serveur de test, et rien de réel n'y tourne.
- Les règles de LWS sur les tests de charge sont vérifiées (la protection anti-DDoS peut bloquer votre adresse).
- k6 est installé : `winget install k6 --source winget`, puis rouvrir PowerShell.
- Connexion stable. Une machine hors de chez vous, avec un gros débit, donne un résultat plus fiable.

## Étapes (PowerShell, à la racine du dépôt)

**1. Vérification (35 s, 1 page par seconde)**

```powershell
.\scripts\load-test\run.ps1
```

Attendu : 0 % d'échecs. Sinon, ne pas continuer.

**2. Mesure du serveur (deuxième fenêtre, à laisser ouverte)**

```powershell
scp scripts/load-test/monitor-vps.sh root@78.24.248.64:/tmp/
ssh root@78.24.248.64 "bash /tmp/monitor-vps.sh"
```

**2 bis. Vérifier que le serveur est au calme (avant chaque test de capacité)**

Le VPS partage sa machine avec d'autres clients : un test lancé pendant qu'elle est chargée ne mesure rien.

```powershell
ssh root@78.24.248.64 "cat /proc/pressure/io; vmstat 2 3"
```

Au calme : la ligne `some` affiche `avg10` sous 2, et la colonne `wa` de `vmstat` est proche de 0. Sinon, attendre
10 minutes et recommencer ; ne pas lancer le test. Le 2 décembre 2026, les mesures de 01:00 et après (attente disque de
20 à 40 % sans cause locale) ont dû être écartées.

**3. Test de capacité (environ 14 min)**

```powershell
.\scripts\load-test\run.ps1 -Mode capacity
```

Paliers : 2, 5, 10, 20, 30, 45, 60, 80, 100 pages par seconde. `Ctrl+C` arrête à tout moment.
Arrêt automatique (à partir de 30 s) : dès que les échecs atteignent 5 % depuis le début,
ou que plus de 5 % des réponses de la fiche ou de la visite dépassent 3 s.

Si le débit reçu approche celui de votre connexion, relancer sans les images : `-NoImages`.
Les paliers se changent avec `-Rates "10,15,20,25"`.

**4. Arrêter la mesure** (`Ctrl+C`) et récupérer les fichiers :

```powershell
scp "root@78.24.248.64:/tmp/loadtest-*.csv" scripts/load-test/
```

**5. Nettoyer les visites créées**

```powershell
scp scripts/load-test/cleanup.sql root@78.24.248.64:/tmp/
ssh root@78.24.248.64 "docker exec -i supabase-db psql -U postgres -d postgres < /tmp/cleanup.sql"
```

## Lire le résultat

Un palier est réussi si : moins de 1 % d'échecs, 95 % des réponses (fiche et visite) sous 1,5 s,
et au moins 90 % du rythme demandé atteint.

| Pendant le test | Facteur limitant |
| --- | --- |
| `cpu_pct` au-dessus de 85 | processeur |
| `ram_disponible_mo` sous 500, ou `swap_mo` qui monte | mémoire |
| `attente_disque_pct` au-dessus de 15 | disque |
| `cpu_vole_pct` au-dessus de 5 | hébergeur (machine physique partagée) |
| Rien de tout cela, mais des temps élevés | réseau, ou machine qui lance le test |

Envoyer ensuite `loadtest-result.json` et les deux fichiers CSV pour mettre à jour le rapport.

## Non mesuré

Téléchargement des fichiers JavaScript, avis, commandes, paiements, inscriptions, tableau de bord marchand,
et comportement avec une base volumineuse (le test tourne sur la petite copie actuelle).
