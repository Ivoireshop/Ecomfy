<#
  SAUVEGARDE COMPLETE d'un projet Supabase (la PROD par defaut) dans backups\<nom>-<date>\ (ignore par Git).
  Base, fichiers Storage, Edge Functions, reglages et secrets. Rien n'est neutralise ni modifie.
  Seule ecriture possible : avec -WithEdgeSecrets, une fonction temporaire est deployee puis supprimee
  (les valeurs des secrets des Edge Functions ne sont lisibles par aucun autre moyen).

  Prerequis : supabase CLI connecte (supabase login), Docker Desktop demarre, node. Pas de mot de passe de base.
  Demande au lancement (jamais ecrits en clair sur le disque) :
    - une phrase de passe (12 caracteres min.) qui chiffre secrets.enc
    - un jeton d'acces Supabase (supabase.com/dashboard/account/tokens), facultatif : reglages Auth

  Usage :
    .\scripts\backup-prod.ps1                      # lecture seule (secrets des fonctions : noms seulement)
    .\scripts\backup-prod.ps1 -WithEdgeSecrets     # + valeurs des secrets des Edge Functions
    .\scripts\backup-prod.ps1 -ProjectRef <ref>    # autre projet (essai sur la dev)

  Relire les secrets :
    $env:BACKUP_PASSPHRASE = '...'; node scripts\backup\secrets.mjs decrypt backups\<dossier>\secrets.enc
#>
param(
  [string]$ProjectRef = 'yfggrceynzcwklbxhgix',
  [switch]$WithEdgeSecrets
)

$ErrorActionPreference = 'Stop'
$PROD = 'yfggrceynzcwklbxhgix'
$repo = Split-Path -Parent $PSScriptRoot
$label = if ($ProjectRef -eq $PROD) { 'prod' } else { $ProjectRef }

function Read-Secret([string]$prompt) {
  $s = Read-Host $prompt -AsSecureString
  [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
}

# ---------- Verifications avant tout ----------
foreach ($t in 'supabase', 'docker', 'node') {
  if (-not (Get-Command $t -ErrorAction SilentlyContinue)) { throw "$t introuvable dans le PATH" }
}
docker info --format '{{.ServerVersion}}' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Docker Desktop n''est pas demarre.' }

Write-Host "Projet vise : $label ($ProjectRef)"
$pass = Read-Secret 'Phrase de passe pour chiffrer les secrets (12 caracteres min.)'
if ($pass.Length -lt 12) { throw 'Phrase de passe trop courte.' }
if ($pass -cne (Read-Secret 'Retaper la phrase de passe')) { throw 'Les deux saisies different.' }
$token = Read-Secret 'Jeton d''acces Supabase (Entree pour passer les reglages Auth)'

# La CLI ecrit en UTF-8 : sans cela, les accents sont abimes en repassant par PowerShell.
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
supabase db query --linked --read-only --project-ref $ProjectRef --agent no -o json 'select 1' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Acces a la base impossible : lancer "supabase login".' }

if ($WithEdgeSecrets) {
  Write-Host "`nUne fonction temporaire sera deployee sur $label ($ProjectRef) puis supprimee."
  if ((Read-Host 'Taper SECRETS pour accepter') -cne 'SECRETS') { throw 'Annule.' }
}

$out = Join-Path $repo "backups\$label-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
foreach ($d in 'db', 'storage', 'functions', 'config') { New-Item -ItemType Directory -Force (Join-Path $out $d) | Out-Null }
# Garde-fou : le dossier doit etre ignore par Git avant qu'on y ecrive des donnees.
git -C $repo check-ignore -q $out
if ($LASTEXITCODE -ne 0) { throw "$out n'est pas ignore par Git. Abandon." }
Write-Host "Dossier : $out"

$report = New-Object System.Collections.Generic.List[string]
function Step([string]$name, [scriptblock]$action) {
  Write-Host "`n== $name"
  try {
    $global:LASTEXITCODE = 0
    & $action
    if ($LASTEXITCODE -ne 0) { throw "code $LASTEXITCODE" }
    $report.Add("OK     $name")
  } catch {
    $report.Add("ECHEC  $name : $_")
    Write-Host "ECHEC : $_" -ForegroundColor Red
  }
}

# ---------- 1. Base ----------
$db = Join-Path $out 'db'
function Dump([string]$file, [string[]]$extra) {
  # Une coupure reseau en plein dump (SSL ferme) laisserait un fichier tronque : on recommence jusqu'a 3 fois.
  foreach ($try in 1..3) {
    supabase db dump --project-ref $ProjectRef -f (Join-Path $db $file) @extra
    if ($LASTEXITCODE -eq 0) { return }
    if ($try -lt 3) { Write-Host "Echec du dump $file (essai $try/3), nouvel essai dans 10 s..." -ForegroundColor Yellow; Start-Sleep 10 }
  }
}
Step 'Roles'               { Dump 'roles.sql' @('--role-only') }
Step 'Structure public'    { Dump 'schema_public.sql' @() }
Step 'Structure auth'      { Dump 'schema_auth.sql' @('-s', 'auth') }
Step 'Structure storage'   { Dump 'schema_storage.sql' @('-s', 'storage') }
# Un seul export pour les donnees de l'application : une seule photo, coherente entre tables.
Step 'Donnees (public, comptes, storage, migrations)' {
  Dump 'data.sql' @('--data-only', '--use-copy', '-s', 'public,auth,storage,supabase_migrations',
                    '-x', 'auth.schema_migrations,storage.migrations,storage.buckets_vectors,storage.vector_indexes')
}
Step 'Files pgmq (e-mails en attente)' { Dump 'data_pgmq.sql' @('--data-only', '--use-copy', '-s', 'pgmq') }
Step 'Taches cron, Realtime, extensions, comptes de lignes' {
  $json = supabase db query --linked --read-only --project-ref $ProjectRef --agent no -o json --file (Join-Path $PSScriptRoot 'backup\db-extras.sql')
  if ($LASTEXITCODE -eq 0) { Set-Content (Join-Path $db 'extras.json') $json -Encoding utf8 }
}

# ---------- 2. Edge Functions (avant la fonction temporaire) ----------
$fnDir = Join-Path $out 'functions'
Step 'Edge Functions deployees' {
  New-Item -ItemType Directory -Force (Join-Path $fnDir 'supabase\functions') | Out-Null
  Copy-Item (Join-Path $repo 'supabase\config.toml') (Join-Path $fnDir 'supabase\config.toml')
  $list = supabase functions list --project-ref $ProjectRef -o json
  Set-Content (Join-Path $out 'config\functions.json') $list -Encoding utf8
  $fns = $list | ConvertFrom-Json
  $failed = @()
  foreach ($f in $fns) {
    $slug = if ($f.slug) { $f.slug } else { $f.name }
    supabase functions download $slug --project-ref $ProjectRef --use-api --workdir $fnDir
    if ($LASTEXITCODE -ne 0) { $failed += $slug }
  }
  $report.Add("       $(@($fns).Count) fonctions")
  if ($failed) { throw "non telechargees : $($failed -join ', ')" }
  $global:LASTEXITCODE = 0
}

# ---------- 3. Fichiers Storage ----------
Step 'Fichiers Storage' {
  $keys = supabase projects api-keys --project-ref $ProjectRef --reveal -o json | ConvertFrom-Json
  $k = $keys | Where-Object { $_.name -eq 'service_role' } | Select-Object -First 1
  if (-not $k) { $k = $keys | Where-Object { $_.api_key -like 'sb_secret_*' } | Select-Object -First 1 }
  if (-not $k) { throw 'cle service introuvable' }
  $env:SRC_URL = "https://$ProjectRef.supabase.co"; $env:SRC_KEY = $k.api_key
  $env:OUT_DIR = Join-Path $out 'storage'
  try { node (Join-Path $PSScriptRoot 'backup\storage-download.mjs') | ForEach-Object { Write-Host $_; if ($_ -like 'Storage :*') { $report.Add("       $_") } } }
  finally { Remove-Item Env:SRC_URL, Env:SRC_KEY, Env:OUT_DIR -ErrorAction SilentlyContinue }
}

# ---------- 4. Secrets et reglages (chiffres) ----------
Step 'Secrets et reglages (secrets.enc)' {
  $env:PROJECT_REF = $ProjectRef; $env:BACKUP_PASSPHRASE = $pass
  $env:SUPABASE_ACCESS_TOKEN = $token
  $env:WITH_EDGE_SECRETS = if ($WithEdgeSecrets) { '1' } else { '0' }
  # Le jeton saisi ne sert qu'aux reglages ; la CLI garde sa propre session s'il est vide.
  if (-not $token) { Remove-Item Env:SUPABASE_ACCESS_TOKEN -ErrorAction SilentlyContinue }
  # Ces lignes ne contiennent que des comptes et des noms de secrets, jamais de valeur.
  try { node (Join-Path $PSScriptRoot 'backup\secrets.mjs') export (Join-Path $out 'secrets.enc') | ForEach-Object { Write-Host $_; $report.Add("       $_") } }
  finally {
    Remove-Item Env:PROJECT_REF, Env:BACKUP_PASSPHRASE, Env:SUPABASE_ACCESS_TOKEN, Env:WITH_EDGE_SECRETS -ErrorAction SilentlyContinue
  }
}

# ---------- Rapport ----------
$empty = Get-ChildItem $db -File | Where-Object Length -eq 0 | ForEach-Object Name
if ($empty) { $report.Add("ECHEC  fichiers vides : $($empty -join ', ')") }
$files = Get-ChildItem $out -Recurse -File
$report.Add('')
$report.Add("Projet : $ProjectRef   Date : $(Get-Date -Format s)")
$report.Add("Total : $($files.Count) fichiers, $([math]::Round(($files | Measure-Object Length -Sum).Sum / 1MB, 1)) Mo")
$report.Add('')
$report.Add('A noter a la main (non exportable) :')
$report.Add('  - secret JWT (Dashboard > Settings > JWT Keys)')
$report.Add('  - variables d''environnement du front (Vercel > Settings > Environment Variables)')
$report.Add('  - mots de passe SMTP et secret Google s''ils apparaissent masques dans secrets.enc')
$report.Add('  - adresses de webhook declarees chez GeniusPay, Meta, Google')
if (-not $WithEdgeSecrets) { $report.Add('  - VALEURS des secrets des Edge Functions (relancer avec -WithEdgeSecrets)') }
Set-Content (Join-Path $out 'RAPPORT.txt') $report -Encoding utf8
Write-Host "`n---------- RAPPORT ----------"
$report | ForEach-Object { Write-Host $_ }
Write-Host "`nDonnees personnelles en clair dans ce dossier : en garder une copie sur un support chiffre."
