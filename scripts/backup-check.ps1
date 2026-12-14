<#
  Controle le secrets.enc d'une sauvegarde : noms et comptes seulement, aucune valeur affichee.
  Usage :  .\scripts\backup-check.ps1                     # la sauvegarde la plus recente
           .\scripts\backup-check.ps1 backups\<dossier>
#>
param([string]$Folder)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
if (-not $Folder) {
  $Folder = Get-ChildItem (Join-Path $repo 'backups') -Directory |
    Where-Object { Test-Path (Join-Path $_.FullName 'secrets.enc') } |
    Sort-Object LastWriteTime | Select-Object -Last 1 -ExpandProperty FullName
}
if (-not $Folder) { throw 'Aucune sauvegarde avec secrets.enc dans backups\' }
Write-Host "Dossier : $Folder"

$s = Read-Host 'Phrase de passe' -AsSecureString
$env:BACKUP_PASSPHRASE = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
try { node (Join-Path $PSScriptRoot 'backup\secrets.mjs') check (Join-Path $Folder 'secrets.enc') }
finally { Remove-Item Env:BACKUP_PASSPHRASE -ErrorAction SilentlyContinue }
