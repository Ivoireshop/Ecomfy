# Pays du visiteur par Apache + MaxMind (devises d'affichage)

Décision du 14/12/2026 : le pays est déduit de l'IP **sur le VPS** (mod_maxminddb, base GeoLite2), sans service tiers. Remplace l'option A du plan [`PLAN-DEVISES-2026-12.md`](PLAN-DEVISES-2026-12.md).

## Fonctionnement

1. Si les devises sont actives, le front envoie une requête `HEAD /geo.txt` (même origine : la CSP ne change pas, le service worker ne l'intercepte pas).
2. Apache, grâce à mod_maxminddb, répond avec l'en-tête `X-Geo-Country: FR` (règle dans `public/.htaccess`, bloc `geo.txt`).
3. Le front garde le pays pour la session de l'onglet dans `sessionStorage` (`ecomfy-geo-country`) : une nouvelle visite le relit, un changement de pays n'est jamais ignoré plus longtemps, puis choisit la devise : pays d'abord (`currencyForCountry`), fuseau horaire en repli.
4. Module absent, en-tête manquant, erreur ou délai de 1,5 s dépassé : repli sur le fuseau horaire, comme avant. **Le front peut donc être déployé avant l'installation du serveur, sans risque.**
5. Un pays connu mais sans devise gérée (ex. `CI`, `SN`) reste en FCFA, sans retomber sur le fuseau.

Aucune IP n'est stockée ni transmise : Apache la lit pour la requête en cours et ne garde que le code pays dans la réponse.

## Installation sur le VPS (Ubuntu 24.04, faite le 14/12/2026)

Le paquet `libapache2-mod-maxminddb` **n'existe pas** sur Ubuntu 24.04 (noble) : le module se compile depuis les sources de MaxMind. Pré-requis : un compte MaxMind gratuit (GeoLite2), son identifiant de compte et une clé de licence ; la licence GeoLite2 demande une mention d'attribution dans les mentions légales.

**1. Base de données**

```bash
apt install geoipupdate
nano /etc/GeoIP.conf        # AccountID, LicenseKey et EditionIDs GeoLite2-Country (pays seulement)
geoipupdate -v
ls -l /var/lib/GeoIP/GeoLite2-Country.mmdb
```

Le paquet active seul le timer de mise à jour (`systemctl list-timers | grep geoip`). Si `GeoLite2-City` a été téléchargé par défaut, le supprimer (`rm /var/lib/GeoIP/GeoLite2-City.mmdb`) : seul le pays est utilisé.

**2. Compilation du module** (version 1.3.0 au 14/12/2026)

```bash
apt install -y apache2-dev libmaxminddb-dev build-essential autoconf automake libtool git
cd /usr/local/src
git clone https://github.com/maxmind/mod_maxminddb.git
cd mod_maxminddb
git checkout $(git tag | sort -V | tail -1)
./bootstrap && ./configure && make
cp src/.libs/mod_maxminddb.so /usr/lib/apache2/modules/
echo 'LoadModule maxminddb_module /usr/lib/apache2/modules/mod_maxminddb.so' > /etc/apache2/mods-available/maxminddb.load
a2enmod maxminddb headers
```

**3. Vhost** `/etc/apache2/sites-enabled/ecomfy.cloud-le-ssl.conf`, dans `<VirtualHost *:443>` (les directives MaxMind ne fonctionnent pas dans `.htaccess`) :

```apache
MaxMindDBEnable On
MaxMindDBFile COUNTRY_DB /var/lib/GeoIP/GeoLite2-Country.mmdb
MaxMindDBEnv MM_COUNTRY_CODE COUNTRY_DB/country/iso_code
```

```bash
apachectl configtest && systemctl restart apache2     # restart (pas reload) : nouveau module
```

Sauvegarde du vhost d'avant : `/root/ecomfy.cloud-le-ssl.conf.avant-maxmind`.

## Vérification

```bash
curl -sI https://ecomfy.cloud/geo.txt | grep -iE "x-geo-country|cache-control"
```

Attendu (à lancer depuis un poste, pas depuis le VPS, sinon c'est le pays du serveur) : `X-Geo-Country: <votre pays>` et `Cache-Control: private, no-store`. Depuis un VPN dans un autre pays, le code change. Sans l'en-tête, vérifier le module (`apachectl -M | grep maxminddb`) et le chemin de la base.

## Limites

- Si un CDN ou un proxy est un jour placé devant le VPS, Apache verra l'IP du proxy : il faudra restaurer l'IP réelle (`mod_remoteip` avec la liste des proxys de confiance) avant que le pays soit juste.
- Un VPN donne la devise du pays du VPN, comme avec le fuseau.
- Précision de GeoLite2 au niveau pays : très bonne, jamais parfaite.
- Les devises restent soumises à l'interrupteur du fondateur (onglet « Devises ») : tant qu'il est coupé, aucune requête `/geo.txt` n'est envoyée.

## Maintenance

- Après une mise à jour **majeure** d'Apache, recompiler le module (étape 2) ; sinon Apache refuse de le charger.
- Une mise à jour mineure (2.4.x) ne le demande pas en principe : contrôler `apachectl configtest` après chaque `apt upgrade` d'Apache.

## Retour arrière

Retirer les 3 lignes MaxMind du vhost et redémarrer Apache : l'en-tête disparaît, le front se rabat sur le fuseau. Aucune migration ni Edge Function dans ce lot.
