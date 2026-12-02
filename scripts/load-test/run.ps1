# Lance le test de charge sur le serveur de TEST. Voir README.md.
param(
  [ValidateSet('smoke', 'capacity')][string]$Mode = 'smoke',
  [string]$Rates = '',
  [switch]$NoImages
)
$ErrorActionPreference = 'Stop'

$envFile = Join-Path $PSScriptRoot '..\..\.env.vps.local'
if (-not (Test-Path $envFile)) { throw "Fichier introuvable : .env.vps.local" }
$line = Select-String -Path $envFile -Pattern '^VITE_SUPABASE_PUBLISHABLE_KEY=' | Select-Object -First 1
if (-not $line) { throw "VITE_SUPABASE_PUBLISHABLE_KEY absente de .env.vps.local" }
$key = $line.Line.Split('=', 2)[1].Trim().Trim('"').Trim("'")

if ($Mode -eq 'capacity') {
  Write-Host "Le serveur de test (test.ecomfy.cloud) va etre charge jusqu'a sa limite, environ 15 minutes." -ForegroundColor Yellow
  Write-Host "Lancez d'abord monitor-vps.sh sur le VPS."
  if ((Read-Host "Tapez TEST-CHARGE pour continuer") -cne 'TEST-CHARGE') { Write-Host "Annule."; exit 1 }
}

$images = '1'
if ($NoImages) { $images = '0' }
$k6Args = @('run', '-e', "ANON_KEY=$key", '-e', "MODE=$Mode", '-e', "IMAGES=$images")
if ($Rates) { $k6Args += @('-e', "RATES=$Rates") }
$k6Args += 'storefront.js'

if (-not (Get-Command k6 -ErrorAction SilentlyContinue)) {
  throw "k6 absent. Installer : winget install k6 --source winget, puis rouvrir PowerShell."
}

Push-Location $PSScriptRoot
try {
  & k6 @k6Args
  $code = $LASTEXITCODE
} finally {
  Pop-Location
}
exit $code
