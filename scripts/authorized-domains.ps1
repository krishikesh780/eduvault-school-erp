# Add a domain to Firebase Auth authorized domains (needed for continueUrl).
param(
    [string]$Project = "eduvault-school-erp",
    [string]$Domain = "smartweb.selectionaim.com"
)
$ErrorActionPreference = "Stop"
$token = gcloud auth print-access-token
$api = "https://identitytoolkit.googleapis.com/admin/v2/projects/$Project/config"

$cfg = curl.exe -s -H "Authorization: Bearer $token" -H "x-goog-user-project: $Project" $api | ConvertFrom-Json
$current = @($cfg.authorizedDomains | Where-Object { $_ })
Write-Host "current: $($current -join ', ')"
if ($current -contains $Domain) { Write-Host "already authorised"; exit 0 }

$next = $current + $Domain
$body = @{ authorizedDomains = $next } | ConvertTo-Json -Depth 4
$tmp = Join-Path $env:TEMP "authdomains.json"
$body | Out-File -Encoding utf8 $tmp
$code = curl.exe -s -o NUL -w "%{http_code}" -X PATCH -H "Authorization: Bearer $token" `
    -H "x-goog-user-project: $Project" -H "Content-Type: application/json" `
    --data-binary "@$tmp" "$api?updateMask=authorizedDomains"
Remove-Item $tmp -Force
Write-Host "PATCH authorizedDomains -> HTTP $code"

$after = curl.exe -s -H "Authorization: Bearer $token" -H "x-goog-user-project: $Project" $api | ConvertFrom-Json
Write-Host "after: $($after.authorizedDomains -join ', ')"
