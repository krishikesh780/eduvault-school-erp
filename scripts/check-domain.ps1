# Check the smartweb.selectionaim.com custom-domain status (Firebase Hosting + DNS).
param(
    [string]$Project = "eduvault-school-erp",
    [string]$Domain = "smartweb.selectionaim.com"
)

$ErrorActionPreference = "Continue"
$token = gcloud auth print-access-token

Write-Host "1/3 Firebase custom domain state..." -ForegroundColor Cyan
$url = "https://firebasehosting.googleapis.com/v1beta1/projects/$Project/sites/$Project/customDomains/$Domain"
$raw = curl.exe -s -H "Authorization: Bearer $token" -H "x-goog-user-project: $Project" $url
$state = $raw | ConvertFrom-Json
if ($state.hostState) {
    Write-Host "   hostState        : $($state.hostState)"
    Write-Host "   ownershipState   : $($state.ownershipState)"
    if ($state.cert) { Write-Host "   certificate      : $($state.cert.type) / $($state.cert.state)" }
} else {
    Write-Host "   $raw"
}

Write-Host "2/3 DNS records..." -ForegroundColor Cyan
$cname = Resolve-DnsName $Domain -Type CNAME -ErrorAction SilentlyContinue
if ($cname) {
    foreach ($r in $cname) { Write-Host "   CNAME  $($r.Name) -> $($r.NameHost)" }
    Write-Host "   CNAME present" -ForegroundColor Green
} else {
    Write-Host "   CNAME missing -> add: $Domain  CNAME  $Project.web.app" -ForegroundColor Yellow
}
$txt = Resolve-DnsName "_acme-challenge.$Domain" -Type TXT -ErrorAction SilentlyContinue
if ($txt) {
    foreach ($r in $txt) { Write-Host "   TXT    $($r.Name) = $($r.Strings -join ',')" }
} else {
    Write-Host "   TXT missing -> add the _acme-challenge record shown in Firebase Console" -ForegroundColor Yellow
}

Write-Host "3/3 HTTPS reachability..." -ForegroundColor Cyan
$code = curl.exe -s -o NUL -w "%{http_code}" "https://$Domain/health"
Write-Host "   https://$Domain/health -> $code"
