<#
  RESTAURATION d'une sauvegarde COMPLETE (scripts/backup-prod.ps1) sur le Supabase auto-hébergé du VPS, devenu la PROD.
  Rien n'est neutralisé : jetons, pixels, appareils, webhooks, sessions et comptes arrivent tels que sauvegardés.
  La base du VPS est REMISE À NEUF (schéma public supprimé, tables auth / storage / historique des migrations vidées),
  puis remplie par la sauvegarde. Ne l'utiliser que pour la vraie bascule (voir docs/BASCULE-PROD-VPS.md).

  Etapes (chacune peut être ignorée) :
    1. Base      : structure public, déclencheurs/policies auth+storage, données (public, auth, storage, migrations),
                   puis comparaison des comptes de lignes avec db\extras.json. Files d'e-mails (pgmq) : -WithPgmq seulement,
                   car restaurer une vieille sauvegarde renverrait d'anciens e-mails.
    2. Storage   : buckets et fichiers (vérifiés par SHA-256), envoyés par l'API du VPS.
    3. Secrets   : Vault recréé (supabase_project_url = adresse interne du VPS), tâches cron recréées,
                   functions.env envoyé par ssh (droits 600, jamais écrit en clair sur ce poste).
  Non restauré, volontairement : roles.sql (rôles déjà présents sur la pile), schémas auth/storage (gérés par GoTrue et Storage),
  Edge Functions (elles viennent du dépôt), réglages Auth (à reporter dans le .env de la pile : SITE_URL, SMTP, Google...).

  Prérequis : psql, node, tunnel SSH direct vers le conteneur de la base (Supavisor refuse postgres) :
      ssh -N -L 54322:<IP du conteneur supabase-db>:5432 root@<vps>
    $env:VPS_DB_URL           = postgresql://postgres:<POSTGRES_PASSWORD>@127.0.0.1:54322/postgres
    $env:VPS_API_URL          = https://<domaine API de prod>      (étape Storage)
    $env:VPS_SERVICE_ROLE_KEY = SERVICE_ROLE_KEY du .env du VPS    (étape Storage)
  Sauvegarde : dossier backups\prod-<date> ; phrase de passe de secrets.enc demandée au lancement.

  Usage :
    .\scripts\restore-backup-to-vps.ps1 -Backup backups\prod-20261214-100000          # vérifications seulement
    .\scripts\restore-backup-to-vps.ps1 -Backup backups\prod-... -Go                  # exécute, après confirmation à taper
    .\scripts\restore-backup-to-vps.ps1 -Backup backups\prod-... -Repetition -Go     # essai sur le VPS de TEST : données neutralisées
    -Repetition : tâches cron coupées et Vault vidé avant l'import ; jetons, pixels, appareils, sessions et webhooks effacés après ;
                  tâches cron recréées INACTIVES ; secrets du Vault remplacés par des valeurs factices.
    -Etape Base | Storage | Secrets : une seule étape à la fois, dans cet ordre (Secrets = Vault, cron, functions.env).
    options : -SkipDb -SkipStorage -SkipSecrets -WithPgmq
              -FunctionsEnvSsh root@78.24.248.64   (sinon functions.env n'est pas envoyé)
              -FunctionsEnvPath /opt/supabase/functions.env
#>
param(
  [Parameter(Mandatory)][string]$Backup,
  [switch]$Go, [switch]$SkipDb, [switch]$SkipStorage, [switch]$SkipSecrets, [switch]$WithPgmq, [switch]$Repetition,
  [ValidateSet('Base', 'Storage', 'Secrets')][string]$Etape,
  [string]$FunctionsEnvSsh,
  [string]$FunctionsEnvPath = '/opt/supabase/functions.env'
)

$ErrorActionPreference = 'Stop'
# UTF-8 sans BOM entre node, PowerShell et ssh : sinon les accents des secrets seraient abîmés.
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$repo   = Split-Path -Parent $PSScriptRoot
$VpsUrl = $env:VPS_DB_URL
$VpsApi = ($env:VPS_API_URL + '').TrimEnd('/')
$Backup = (Resolve-Path $Backup).Path

if ($Etape) { $SkipDb = $Etape -ne 'Base'; $SkipStorage = $Etape -ne 'Storage'; $SkipSecrets = $Etape -ne 'Secrets' }
if ($Repetition -and ($WithPgmq -or $FunctionsEnvSsh)) { throw '-Repetition est incompatible avec -WithPgmq et -FunctionsEnvSsh (vrais e-mails, vrais secrets).' }

# ---------- Garde-fous : la cible est le VPS (tunnel local), jamais un projet cloud ----------
if (-not $VpsUrl) { throw 'VPS_DB_URL non défini.' }
if ($VpsUrl -notmatch '@(127\.0\.0\.1|localhost):\d+/') { throw 'VPS_DB_URL doit passer par le tunnel SSH local (127.0.0.1:<port>). Abandon.' }
if ($VpsUrl -match 'supabase\.(co|com)') { throw 'VPS_DB_URL vise un projet cloud Supabase. Abandon.' }
if (-not $SkipStorage) {
  if ($VpsApi -notmatch '^https://[a-z0-9.-]+$') { throw 'VPS_API_URL doit être https://<domaine> (sans chemin).' }
  if ($VpsApi -match 'supabase\.(co|com)') { throw 'VPS_API_URL vise un projet cloud Supabase. Abandon.' }
  if (-not $env:VPS_SERVICE_ROLE_KEY) { throw 'VPS_SERVICE_ROLE_KEY non défini.' }
}

function Psql([string]$extra, [string]$log) {
  $env:PGCONNECT_TIMEOUT = '15'
  $p = Start-Process psql -ArgumentList "-X -w $extra `"$VpsUrl`"" -NoNewWindow -Wait -PassThru `
        -RedirectStandardOutput "$log.out" -RedirectStandardError "$log.err"
  return $p.ExitCode
}
function ErrCount($log) { if (-not (Test-Path "$log.err")) { 0 } else { @(Select-String -Path "$log.err" -Pattern 'ERROR').Count } }
function Fwd($f) { $f -replace '\\','/' }
function Read-Secret([string]$prompt) {
  $s = Read-Host $prompt -AsSecureString
  [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
}

# ---------- Contrôle de la sauvegarde ----------
Write-Host "Sauvegarde : $Backup"
$need = @('RAPPORT.txt', 'db\schema_public.sql', 'db\schema_auth.sql', 'db\schema_storage.sql', 'db\data.sql', 'db\extras.json', 'storage\manifest.json', 'secrets.enc')
$missing = $need | Where-Object { -not (Test-Path (Join-Path $Backup $_)) }
if ($missing) { throw "Sauvegarde incomplète, absent : $($missing -join ', ')" }
$rapport = Get-Content (Join-Path $Backup 'RAPPORT.txt')
$echecs = @($rapport | Where-Object { $_ -match '^ECHEC' })
if ($echecs) { $echecs | ForEach-Object { Write-Host "  $_" -ForegroundColor Red }; throw 'Le rapport de la sauvegarde contient des échecs. Refaire la sauvegarde.' }
if (Test-Path (Join-Path $Backup 'storage\echecs.log')) { throw 'storage\echecs.log existe : des fichiers Storage manquent dans la sauvegarde.' }
$empty = Get-ChildItem (Join-Path $Backup 'db') -File | Where-Object Length -eq 0
if ($empty) { throw "Fichiers vides dans db : $($empty.Name -join ', ')" }
$rapport | Where-Object { $_ -match '^(Projet|Total)' } | ForEach-Object { Write-Host "  $_" }
if ($WithPgmq -and -not (Test-Path (Join-Path $Backup 'db\data_pgmq.sql'))) { throw 'data_pgmq.sql absent.' }

$failed = @()
$ts  = Get-Date -Format 'yyyyMMdd-HHmmss'
$out = Join-Path $env:TEMP "restore-vps-$ts"
New-Item -ItemType Directory -Force $out | Out-Null
Write-Host "Dossier de travail : $out (journaux seulement ; aucune donnée sauvegardée n'y est copiée)"

Write-Host "Connexion au VPS (tunnel)..."
if ((Psql "-At -c `"select current_database() || ' / ' || version()`"" "$out\ping") -ne 0) { throw "Connexion VPS impossible (tunnel ouvert ?), voir $out\ping.err" }
Write-Host "OK : $(Get-Content "$out\ping.out")"
Psql "-At -c `"select count(*) from pg_namespace where nspname in ('auth','storage')`"" "$out\schemas" | Out-Null
if ((Get-Content "$out\schemas.out") -ne '2') { throw 'Schémas auth/storage absents sur la cible : démarrer toute la pile Supabase du VPS.' }
Psql "-At -c `"select 'Contenu actuel du VPS : ' || (select count(*) from auth.users) || ' utilisateurs'`"" "$out\before" | Out-Null
Write-Host (Get-Content "$out\before.out")

$pass = $null
if (-not $SkipSecrets) {
  $pass = Read-Secret 'Phrase de passe de secrets.enc'
  $env:BACKUP_PASSPHRASE = $pass
  Write-Host "Secrets de la sauvegarde :"
  node (Join-Path $repo 'scripts\restore\secrets-restore.mjs') check (Join-Path $Backup 'secrets.enc')
  if ($LASTEXITCODE -ne 0) { throw 'secrets.enc illisible (phrase de passe ?).' }
}

if (-not $Go) {
  Write-Host "`nMode vérification : rien n'a été écrit. Relance avec -Go pour exécuter."
  return
}
if ($SkipDb) { Write-Host "`nLa base du VPS est conservée. Étapes exécutées : $(@(if (-not $SkipStorage) { 'Storage' }; if (-not $SkipSecrets) { 'Vault + cron' }) -join ', ')" }
else { Write-Host "`nLa base du VPS va être REMISE À NEUF puis remplie avec cette sauvegarde (écrasement irréversible)." }
if ($Repetition) {
  Write-Host "Mode REPETITION : données des marchands neutralisées, tâches cron inactives."
  $word = 'REPETITION'
} else {
  Write-Host "VRAIE BASCULE, rien n'est neutralisé (pour un essai : -Repetition)." -ForegroundColor Yellow
  Write-Host "Cloud gelé (maintenance affichée, cron du cloud en pause), et sauvegarde faite APRÈS le gel ?"
  $word = 'RESTAURE-PROD'
}
if ((Read-Host "Tape $word pour continuer") -cne $word) { throw 'Annulé.' }

$extrasJson = Get-Content (Join-Path $Backup 'db\extras.json') -Raw | ConvertFrom-Json
function FindSnapshot($o) {
  if ($null -eq $o) { return $null }
  # Les tableaux d'abord : leurs propriétés (SyncRoot) se renvoient eux-mêmes, d'où une récursion sans fin.
  if ($o -is [array]) { foreach ($i in $o) { $r = FindSnapshot $i; if ($r) { return $r } }; return $null }
  if ($o -isnot [System.Management.Automation.PSCustomObject]) { return $null }
  if ($o.PSObject.Properties.Name -contains 'snapshot') { $s = $o.snapshot; if ($s -is [string]) { return $s | ConvertFrom-Json } else { return $s } }
  foreach ($p in $o.PSObject.Properties) { $r = FindSnapshot $p.Value; if ($r) { return $r } }
  return $null
}
$snap = FindSnapshot $extrasJson
if (-not $snap) { throw 'extras.json : « snapshot » introuvable.' }

# ---------- 0. Répétition : plus rien ne peut partir du VPS pendant l'import ----------
if ($Repetition -and -not $SkipDb) {
  @'
select cron.alter_job(jobid, active := false) from cron.job where active;
delete from vault.secrets;
select 'actifs=' || (select count(*) from cron.job where active) || ' vault=' || (select count(*) from vault.secrets);
'@ | Set-Content "$out\coupe.sql" -Encoding ascii
  $code = Psql "-At -v ON_ERROR_STOP=1 -f `"$(Fwd "$out\coupe.sql")`"" "$out\coupe"
  if ($code -ne 0 -or (Get-Content "$out\coupe.out" | Select-Object -Last 1) -ne 'actifs=0 vault=0') { throw "Tâches cron ou Vault non coupés, rien n'a été restauré : voir $out\coupe.err" }
  Write-Host "`n[0/3] Tâches cron coupées, Vault vidé"
}

# ---------- 1. Base ----------
if (-not $SkipDb) {
  $db = Join-Path $Backup 'db'

  # Déclencheurs et policies sur auth.* / storage.* qui dépendent de fonctions public
  $extras = New-Object System.Collections.Generic.List[string]
  $stmt = $null
  foreach ($line in (Get-Content "$db\schema_auth.sql", "$db\schema_storage.sql")) {
    if ($stmt -eq $null) {
      if ($line -match '^CREATE (OR REPLACE )?TRIGGER .* ON "?(auth|storage)"?\..*EXECUTE (FUNCTION|PROCEDURE) "?public"?\.' -or
          $line -match '^CREATE POLICY .* ON "?storage"?\."?(objects|buckets)"?') { $stmt = $line } else { continue }
    } else { $stmt += "`n" + $line }
    if ($stmt -match ';\s*$') { $extras.Add($stmt); $stmt = $null }
  }
  Set-Content "$out\extras.sql" $extras -Encoding utf8
  Write-Host "`n[1/3] Base : $(@($extras).Count) triggers/policies auth+storage à rejouer"

  @'
do $$ declare r record; begin
  for r in select t.tgname, c.relnamespace::regnamespace::text sch, c.relname
           from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc p on p.oid = t.tgfoid
           where not t.tgisinternal and p.pronamespace = 'public'::regnamespace
             and c.relnamespace::regnamespace::text in ('auth','storage') loop
    execute format('drop trigger if exists %I on %I.%I', r.tgname, r.sch, r.relname);
  end loop;
  for r in select policyname, schemaname, tablename from pg_policies where schemaname = 'storage' loop
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
end $$;
drop schema if exists public cascade;
create schema public;
grant usage on schema public to postgres, anon, authenticated, service_role;
grant all on schema public to postgres, service_role;
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
'@ | Set-Content "$out\prelude.sql" -Encoding utf8
  @'
do $$ declare r record; begin
  for r in select schemaname, tablename from pg_tables
           where (schemaname in ('auth','supabase_migrations') and not (schemaname = 'auth' and tablename = 'schema_migrations'))
              or (schemaname = 'storage' and tablename in ('objects','buckets','prefixes','s3_multipart_uploads','s3_multipart_uploads_parts'))
              or (schemaname = 'pgmq' and (tablename like 'q\_%' or tablename like 'a\_%')) loop
    execute format('delete from %I.%I', r.schemaname, r.tablename);
  end loop;
end $$;
'@ | Set-Content "$out\truncate.sql" -Encoding utf8

  $rep = '-c "set session_replication_role = replica"'
  $steps = @(
    @('prelude',  "-f `"$(Fwd "$out\prelude.sql")`""),
    @('schema',   "-f `"$(Fwd "$db\schema_public.sql")`""),
    @('extras',   "-f `"$(Fwd "$out\extras.sql")`""),
    @('truncate', "$rep -f `"$(Fwd "$out\truncate.sql")`""),
    @('data',     "$rep -f `"$(Fwd "$db\data.sql")`"")
  )
  if ($WithPgmq) { $steps += ,@('pgmq', "$rep -f `"$(Fwd "$db\data_pgmq.sql")`"") }
  foreach ($s in $steps) {
    $code = Psql $s[1] "$out\restore_$($s[0])"
    Write-Host ("      {0,-10} code={1}  erreurs={2}" -f $s[0], $code, (ErrCount "$out\restore_$($s[0])"))
  }
  Write-Host "      Détail des erreurs : $out\restore_*.err (des tables auth du cloud peuvent manquer dans la version de GoTrue du VPS)"

  # Comptes de lignes : sauvegarde (extras.json) contre VPS
  $skip = @('auth.schema_migrations', 'storage.migrations', 'storage.buckets_vectors', 'storage.vector_indexes')
  $exp = @{}
  foreach ($p in $snap.row_counts.PSObject.Properties) {
    if ($p.Name -match '^(public|auth|storage|supabase_migrations)\.' -and $skip -notcontains $p.Name) { $exp[$p.Name] = [int64]$p.Value }
  }
  Psql "-At -c `"select schemaname || '.' || tablename from pg_tables where schemaname in ('public','auth','storage','supabase_migrations')`"" "$out\tables" | Out-Null
  $have = @{}; foreach ($t in Get-Content "$out\tables.out") { $have[$t] = $true }
  $absent = @($exp.Keys | Where-Object { -not $have[$_] })
  $sql = ($exp.Keys | Where-Object { $have[$_] } | ForEach-Object { $q = $_ -split '\.', 2; "select '$_', count(*) from `"$($q[0])`".`"$($q[1])`"" }) -join "`nunion all`n"
  Set-Content "$out\count.sql" ($sql + ';') -Encoding utf8
  Psql "-At -F , -f `"$(Fwd "$out\count.sql")`"" "$out\count" | Out-Null

  # Neutralisation juste après le comptage (qui doit porter sur les données telles que sauvegardées).
  if ($Repetition) {
    @'
begin;
set local session_replication_role = replica;
delete from auth.sessions; delete from auth.refresh_tokens; delete from auth.flow_state; delete from auth.one_time_tokens;
update public.shop_secrets set facebook_access_token = null, tiktok_access_token = null, snapchat_access_token = null,
  ga4_api_secret = null, google_ads_conversion_id = null, google_ads_conversion_label = null, weekly_finance_email_enabled = false;
update public.ad_accounts set access_token = null, is_active = false;
update public.meta_ads_connections set access_token = 'neutralise-repetition';
update public.shop_seo_connections set google_access_token = null, google_refresh_token = null;
update public.shops set facebook_pixels = '{}', tiktok_pixels = '{}', snapchat_pixels = '{}',
  google_analytics_ids = '{}', google_analytics_code = '', ga4_measurement_id = null;
update public.api_keys set is_active = false;
update public.ecomfy_api_webhook_endpoints set is_active = false;
delete from public.device_tokens;
delete from public.push_subscriptions;
commit;
notify pgrst, 'reload schema';
select 'restants=' || (
    (select count(*) from public.shop_secrets where coalesce(facebook_access_token, tiktok_access_token, snapchat_access_token, ga4_api_secret) is not null)
  + (select count(*) from public.ad_accounts where access_token is not null)
  + (select count(*) from public.shops where cardinality(facebook_pixels) + cardinality(tiktok_pixels) + cardinality(snapchat_pixels) + cardinality(google_analytics_ids) > 0 or ga4_measurement_id is not null)
  + (select count(*) from public.api_keys where is_active)
  + (select count(*) from public.ecomfy_api_webhook_endpoints where is_active)
  + (select count(*) from public.device_tokens) + (select count(*) from public.push_subscriptions)
  + (select count(*) from auth.sessions) + (select count(*) from auth.refresh_tokens));
'@ | Set-Content "$out\neutralise.sql" -Encoding ascii
    $code = Psql "-At -v ON_ERROR_STOP=1 -f `"$(Fwd "$out\neutralise.sql")`"" "$out\neutralise"
    if ($code -ne 0 -or (Get-Content "$out\neutralise.out" | Select-Object -Last 1) -ne 'restants=0') {
      throw "NEUTRALISATION ECHOUEE : la base du VPS contient de vrais jetons. Ne pas démarrer les Edge Functions. Voir $out\neutralise.err"
    }
    Write-Host '      Jetons, pixels, appareils, sessions et webhooks neutralisés (0 restant)'
  }
  $bad = 0
  foreach ($l in Get-Content "$out\count.out") {
    $t, $n = $l -split ','
    if ([int64]$n -ne $exp[$t]) { $bad++; Write-Host "      ECART $t : sauvegarde=$($exp[$t]) vps=$n" -ForegroundColor Red }
  }
  foreach ($t in $absent) { Write-Host "      ABSENTE sur le VPS : $t (sauvegarde=$($exp[$t]))" -ForegroundColor Yellow }
  Write-Host "      $($exp.Count) tables comparées, $bad écart(s), $($absent.Count) absente(s)"
  if ($bad -gt 0) { Write-Host "      NE PAS poursuivre la bascule tant qu'il reste un écart (hors tables auth absentes à expliquer)." -ForegroundColor Red }
}

# ---------- 2. Storage ----------
if (-not $SkipStorage) {
  Write-Host "`n[2/3] Storage -> $VpsApi"
  $env:BACKUP_STORAGE_DIR = Join-Path $Backup 'storage'
  $env:DST_URL = $VpsApi; $env:DST_KEY = $env:VPS_SERVICE_ROLE_KEY
  $env:FAIL_LOG = "$out\storage-failures.log"
  try { node (Join-Path $repo 'scripts\restore\storage-upload.mjs') }
  finally { Remove-Item Env:BACKUP_STORAGE_DIR, Env:DST_URL, Env:DST_KEY, Env:FAIL_LOG -ErrorAction SilentlyContinue }
  if ($LASTEXITCODE -ne 0) { $failed += 'Storage'; Write-Host "      Échecs : voir $out\storage-failures.log" -ForegroundColor Red }
}

# ---------- 3. Secrets, cron, functions.env ----------
if (-not $SkipSecrets) {
  Write-Host "`n[3/3] Vault, cron, functions.env"
  $env:VPS_DB_URL = $VpsUrl
  if ($Repetition) { $env:REPETITION = '1' }
  try {
    node (Join-Path $repo 'scripts\restore\secrets-restore.mjs') vault (Join-Path $Backup 'secrets.enc')
    if ($LASTEXITCODE -ne 0) { $failed += 'Vault'; Write-Host '      Vault : échec' -ForegroundColor Red }
    node (Join-Path $repo 'scripts\restore\secrets-restore.mjs') cron (Join-Path $Backup 'db\extras.json')
    if ($LASTEXITCODE -ne 0) { $failed += 'Cron'; Write-Host '      Cron : échec' -ForegroundColor Red }
    if ($FunctionsEnvSsh) {
      # Les valeurs passent du processus node au ssh par le tube : jamais de fichier en clair sur ce poste.
      $envText = node (Join-Path $repo 'scripts\restore\secrets-restore.mjs') edge-env (Join-Path $Backup 'secrets.enc')
      if ($LASTEXITCODE -ne 0) { Write-Host '      functions.env : échec' -ForegroundColor Red }
      else {
        $dest = $FunctionsEnvPath
        ($envText -join "`n") + "`n" | ssh $FunctionsEnvSsh "umask 077; cp -p '$dest' '$dest.avant-restauration' 2>/dev/null; cat > '$dest' && chmod 600 '$dest'"
        if ($LASTEXITCODE -eq 0) { Write-Host "      functions.env envoyé vers ${FunctionsEnvSsh}:$dest (ancien fichier gardé en .avant-restauration)" }
        else { Write-Host '      functions.env : envoi ssh échoué' -ForegroundColor Red }
      }
    } else { Write-Host '      functions.env non envoyé (-FunctionsEnvSsh absent) : secrets des Edge Functions à poser à la main.' }
  } finally { Remove-Item Env:BACKUP_PASSPHRASE, Env:REPETITION -ErrorAction SilentlyContinue }
}

if ($failed) {
  Write-Host "`nINCOMPLET, étapes en échec : $($failed -join ', '). Corriger puis relancer en ignorant les étapes réussies (-SkipDb, -SkipStorage)." -ForegroundColor Red
  Write-Host "Journaux : $out"
  exit 1
}
if ($Repetition) {
  Write-Host "`nRépétition : $(if ($Etape) { "étape $Etape terminée" } else { 'terminée' }). Tâches cron inactives et Vault sans vrais secrets : à remettre à la main pour tester les Edge Functions."
  Write-Host "Journaux : $out"
  return
}
Write-Host "`nA FAIRE ensuite SUR LE VPS :"
Write-Host "  - .env de la pile : SITE_URL, ADDITIONAL_REDIRECT_URLS, SMTP réel (TLS + identifiant), Google de prod, ENABLE_PHONE_SIGNUP=false (réglages Auth du cloud : voir secrets.enc, config)"
Write-Host "  - retirer EMAIL_MODE=redirect de functions.env s'il est resté, recréer functions puis : docker restart supabase-envoy"
Write-Host "  - réécrire les URL Storage « <ref>.supabase.co » vers $VpsApi (colonnes texte et JSON, avec comptage avant/après)"
Write-Host "  - bash deploy/apply-migrations-vps.sh --mark-applied deploy/vps-migrations-deja-en-prod.txt, puis sans option pour lister"
Write-Host "  - bash deploy/vps-prod-check.sh"
Write-Host "Supprimer $out (journaux). Terminé."
