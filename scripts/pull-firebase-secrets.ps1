# Hydrate backend/.env with the secrets local development needs.
# Reads GCP Secret Manager and only fills keys that are missing or empty,
# so existing local values are never overwritten.
# Written as ASCII (no BOM) - a UTF-8 BOM silently breaks the first key.
param(
    [string]$Project = "eduvault-school-erp"
)

$ErrorActionPreference = "Stop"
$envFile = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\backend\.env"))
if (-not (Test-Path $envFile)) {
    Write-Host "backend/.env not found - copy backend/.env.example first" -ForegroundColor Yellow
    exit 1
}

function Get-SecretValue([string]$Name) {
    $raw = gcloud secrets versions access latest --secret=$Name --project=$Project 2>$null
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($raw)) { return $null }
    return ($raw -join "`n").Trim()
}

# Secrets that local development needs for Firebase identity + Supabase DB.
$wanted = [ordered]@{
    DATABASE_URL        = "DATABASE_URL"
    SECRET_KEY          = "SECRET_KEY"
    FIREBASE_API_KEY    = "FIREBASE_API_KEY"
    FIREBASE_CREDENTIALS = "FIREBASE_CREDENTIALS"
}

$lines = @(Get-Content $envFile)
# Drop a BOM from a previous bad write (it silently breaks the first key).
$fixedBom = $false
if ($lines.Count -gt 0 -and $lines[0].StartsWith([char]0xFEFF)) {
    $lines[0] = $lines[0].TrimStart([char]0xFEFF)
    $fixedBom = $true
}

$present = @{}
foreach ($line in $lines) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$') {
        if (-not [string]::IsNullOrWhiteSpace($matches[2])) { $present[$matches[1]] = $true }
    }
}

$added = @()
foreach ($key in $wanted.Keys) {
    if ($present.ContainsKey($key)) { continue }
    $value = Get-SecretValue $wanted[$key]
    if (-not $value) { Write-Host "  skip $key (secret missing in $Project)" -ForegroundColor Yellow; continue }
    if ($key -eq "FIREBASE_CREDENTIALS") { $value = ($value -replace "\r?\n", "") }

    $lines = @($lines | Where-Object { $_ -notmatch ("^\s*" + $key + "\s*=") })
    $lines += "$key=$value"
    $added += $key
}

if ($added.Count -eq 0 -and -not $fixedBom) {
    Write-Host "backend/.env already complete - nothing changed." -ForegroundColor Green
    exit 0
}

Set-Content -Path $envFile -Value $lines -Encoding ascii
if ($added.Count -gt 0) {
    Write-Host ("backend/.env updated: " + ($added -join ", ")) -ForegroundColor Green
}
if ($fixedBom) {
    Write-Host "backend/.env rewritten without BOM (this was breaking the first key)." -ForegroundColor Green
}
Write-Host "Restart the local backend for the change to apply." -ForegroundColor Cyan
