# Pays du visiteur par Apache + MaxMind (devises d'affichage)

Décision du 14/12/2026 : le pays est déduit de l'IP **sur le VPS** (mod_maxminddb, base GeoLite2), sans service tiers. Remplace l'option A du plan [`PLAN-DEVISES-2026-12.md`](PLAN-DEVISES-2026-12.md).

## Fonctionnement

1. Si les devises sont actives, le front envoie une requête `HEAD /geo.txt` (même origine : la CSP ne change pas, le service worker ne l'intercepte pas).
2. Apache, grâce à mod_maxminddb, répond avec l'en-tête `X-Geo-Country: FR` (règle dans `public/.htaccess`, bloc `geo.txt`).
3. Le front garde le pays 24 h dans `localStorage` (`ecomfy-geo-country`), puis choisit la devise : pays d'abord (`currencyForCountry`), fuseau horaire en repli.
4. Module absent, en-tête manquant, erreur ou délai de 1,5 s dépassé : repli sur le fuseau horaire, comme avant. **Le front peut donc être déployé avant l'installation du serveur, sans risque.**
5. Un pays connu mais sans devise gérée (ex. `CI`, `SN`) reste en FCFA, sans retomber sur le fuseau.

Aucune IP n'est stockée ni transmise : Apache la lit pour la requête en cours et ne garde que le code pays dans la réponse.

## Installation sur le VPS (à faire par l'administrateur)

Pré-requis : un compte MaxMind gratuit (GeoLite2), son identifiant de compte et une clé de licence ; accepter la licence GeoLite2 (mention d'attribution demandée par MaxMind, à placer dans les mentions légales).

```bash
sudo apt update
sudo apt install libapache2-mod-maxminddb geoipupdate
```

`/etc/GeoIP.conf` :

```
AccountID <identifiant>
LicenseKey <clé>
EditionIDs GeoLite2-Country
```

Première récupération de la base, puis vérification :

```bash
sudo geoipupdate -v
ls -l /var/lib/GeoIP/GeoLite2-Country.mmdb
```

Mise à jour automatique : vérifier qu'un timer ou une tâche cron de `geoipupdate` existe (`systemctl list-timers | grep -i geoip` ou `/etc/cron.d/geoipupdate`) ; sinon ajouter une exécution hebdomadaire. La base est mise à jour par MaxMind le mardi et le vendredi.

Dans le vhost `ecomfy.cloud-le-ssl.conf` (les directives MaxMind ne fonctionnent pas dans `.htaccess`), à l'intérieur de `<VirtualHost>` :

```apache
MaxMindDBEnable On
MaxMindDBFile COUNTRY_DB /var/lib/GeoIP/GeoLite2-Country.mmdb
MaxMindDBEnv MM_COUNTRY_CODE COUNTRY_DB/country/iso_code
```

```bash
sudo a2enmod maxminddb headers     # maxminddb est activé par le paquet sur Debian/Ubuntu ; vérifier
sudo apachectl configtest && sudo systemctl reload apache2
```

## Vérification

```bash
curl -sI https://ecomfy.cloud/geo.txt | grep -iE "x-geo-country|cache-control"
```

Attendu : `X-Geo-Country: <votre pays>` et `Cache-Control: private, no-store`. Depuis un VPN dans un autre pays, le code change. Sans l'en-tête, vérifier le module (`apachectl -M | grep maxminddb`) et le chemin de la base.

## Limites

- Si un CDN ou un proxy est un jour placé devant le VPS, Apache verra l'IP du proxy : il faudra restaurer l'IP réelle (`mod_remoteip` avec la liste des proxys de confiance) avant que le pays soit juste.
- Un VPN donne la devise du pays du VPN, comme avec le fuseau.
- Précision de GeoLite2 au niveau pays : très bonne, jamais parfaite.
- Les devises restent soumises à l'interrupteur du fondateur (onglet « Devises ») : tant qu'il est coupé, aucune requête `/geo.txt` n'est envoyée.

## Retour arrière

Retirer les 3 lignes MaxMind du vhost et recharger Apache : l'en-tête disparaît, le front se rabat sur le fuseau. Aucune migration ni Edge Function dans ce lot.
