# One-click deploy for EduVault School ERP.
#
#   .\deploy-cloudrun.ps1                 -> triggers GitHub Actions "Deploy Production" and watches it
#   .\deploy-cloudrun.ps1 -SkipTests      -> same, bypassing the CI gate (emergency)
#   .\deploy-cloudrun.ps1 -Rollback <rev> -> shifts 100% traffic to an existing Cloud Run revision
#   .\deploy-cloudrun.ps1 -Local          -> emergency local build + push + deploy (no CI)
param(
    [string]$Project = "eduvault-school-erp",
    [string]$Service = "eduvault-api",
    [string]$Region = "asia-south1",
    [string]$GitHubRepo = "krishikesh780/eduvault-school-erp",
    [string]$ArRepo = "eduvault",
    [string]$Bucket = "eduvault-uploads",
    [string]$CdnBase = "https://storage.googleapis.com/eduvault-uploads",
    [string]$Rollback = "",
    [switch]$SkipTests,
    [switch]$Local
)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot

# --------------------------------------------------------------------------
# Rollback mode
# --------------------------------------------------------------------------
if ($Rollback) {
    Write-Host "Triggering rollback workflow -> $Rollback" -ForegroundColor Yellow
    gh workflow run rollback.yml --repo $GitHubRepo --ref main --field revision=$Rollback
    Start-Sleep -Seconds 5
    $runId = gh run list --repo $GitHubRepo --workflow rollback.yml --limit 1 --json databaseId --jq ".[0].databaseId"
    gh run watch $runId --repo $GitHubRepo --exit-status
    exit $LASTEXITCODE
}

# --------------------------------------------------------------------------
# Shared preflight: the key-encryption key for rotatable signing keys
# --------------------------------------------------------------------------
# MASTER_KEY must exist BEFORE the workflow runs: deploy.yml now mounts it
# unconditionally, so a missing secret makes the new revision refuse to start.
# Creating it is safe at any time — app/core/secrets_store.py tries every KEK
# candidate on read (MASTER_KEY, then the SECRET_KEY-derived KEK, then the local
# file), so switching MASTER_KEY on cannot orphan keys that were already saved.
function Ensure-MasterKey {
    cmd /c "gcloud secrets describe MASTER_KEY --project=$Project >nul 2>&1"
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Creating MASTER_KEY secret (first run)..." -ForegroundColor Cyan
        $mk = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 56 | ForEach-Object { [char]$_ })
        $mk | gcloud secrets create MASTER_KEY --project=$Project --replication-policy=automatic --data-file=- --quiet
        if ($LASTEXITCODE -ne 0) { throw "could not create MASTER_KEY secret" }
    }
}

# --------------------------------------------------------------------------
# Default: one-click through GitHub Actions (auditable, reproducible)
# --------------------------------------------------------------------------
if (-not $Local) {
    Ensure-MasterKey
    Write-Host "Triggering 'Deploy Production' on $GitHubRepo ..." -ForegroundColor Cyan
    $ghArgs = @("workflow", "run", "deploy.yml", "--repo", $GitHubRepo, "--ref", "main")
    if ($SkipTests) { $ghArgs += @("--field", "skip_tests=true") }
    gh @ghArgs
    Start-Sleep -Seconds 5
    $runId = gh run list --repo $GitHubRepo --workflow deploy.yml --limit 1 --json databaseId --jq ".[0].databaseId"
    Write-Host "Watching run $runId ..." -ForegroundColor Cyan
    gh run watch $runId --repo $GitHubRepo --exit-status
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Deployment failed. See https://github.com/$GitHubRepo/actions"
        exit 1
    }
    Write-Host "Deployed: https://smartweb.selectionaim.com" -ForegroundColor Green
    exit 0
}

# --------------------------------------------------------------------------
# Emergency local path: build the same image, push, deploy (no CI, no gate)
# --------------------------------------------------------------------------
Write-Host "LOCAL EMERGENCY DEPLOY (no CI gate)" -ForegroundColor Yellow

$sha = (git -C $root rev-parse HEAD 2>$null)
if (-not $sha) { $sha = "local-" + (Get-Date -Format "yyyyMMddHHmmss") }
$short = $sha.Substring(0, [Math]::Min(7, $sha.Length))
$host_ = "$Region-docker.pkg.dev"
$image = "$host_/$Project/$ArRepo/$Service"

Write-Host "1/5 Ensuring Artifact Registry repo..." -ForegroundColor Cyan
cmd /c "gcloud artifacts repositories describe $ArRepo --location=$Region --project=$Project >nul 2>&1"
if ($LASTEXITCODE -ne 0) {
    gcloud artifacts repositories create $ArRepo --repository-format=docker --location=$Region --project=$Project
}
# Keep the emergency path in sync with CI: a repo without a retention policy
# grows by ~223 MB per deploy.
gcloud artifacts repositories set-cleanup-policies $ArRepo --location=$Region --project=$Project --policy="$root/deploy/artifact-cleanup.json" --quiet
gcloud auth configure-docker $host_ --quiet

Write-Host "2/5 Building image $image`:$short ..." -ForegroundColor Cyan
docker build --build-arg GIT_SHA=$sha -t "${image}:$short" -t "${image}:latest" $root
if ($LASTEXITCODE -ne 0) { throw "docker build failed" }

Write-Host "3/5 Pushing image..." -ForegroundColor Cyan
docker push "${image}:$short"
docker push "${image}:latest"
if ($LASTEXITCODE -ne 0) { throw "docker push failed" }

Write-Host "4/5 Applying migrations (Cloud Run job)..." -ForegroundColor Cyan
gcloud run jobs deploy eduvault-migrate `
    --project=$Project --region=$Region `
    --image="${image}:$short" `
    --command=alembic --args=upgrade,head `
    --set-secrets="DATABASE_URL=DATABASE_URL:latest,SECRET_KEY=SECRET_KEY:latest" `
    --set-env-vars="ENVIRONMENT=production,RUN_DB_SEED=0" `
    --max-retries=1 --task-timeout=900 --quiet
gcloud run jobs execute eduvault-migrate --project=$Project --region=$Region --wait --quiet
if ($LASTEXITCODE -ne 0) { throw "migration job failed - traffic untouched" }

# Keep the nightly backup job on this digest too, or the retention policy
# eventually deletes the image it pins and backups fail silently.
cmd /c "gcloud run jobs describe eduvault-backup --project=$Project --region=$Region >nul 2>&1"
if ($LASTEXITCODE -eq 0) {
    gcloud run jobs update eduvault-backup `
        --project=$Project --region=$Region `
        --image="${image}:$short" --quiet
}

Write-Host "5/5 Deploying revision (no traffic first)..." -ForegroundColor Cyan
$secrets = "DATABASE_URL=DATABASE_URL:latest,SECRET_KEY=SECRET_KEY:latest"
cmd /c "gcloud secrets describe FIREBASE_CREDENTIALS --project=$Project >nul 2>&1"
if ($LASTEXITCODE -eq 0) { $secrets = "$secrets,FIREBASE_CREDENTIALS=FIREBASE_CREDENTIALS:latest" }
cmd /c "gcloud secrets describe FIREBASE_API_KEY --project=$Project >nul 2>&1"
if ($LASTEXITCODE -eq 0) { $secrets = "$secrets,FIREBASE_API_KEY=FIREBASE_API_KEY:latest" }

# Key-encryption key for the rotatable signing keys (Super Admin -> Security & Keys).
# Created once with a random value, then mounted on every revision so keys stored
# in the database survive redeploys and cold starts.
Ensure-MasterKey
$secrets = "$secrets,MASTER_KEY=MASTER_KEY:latest"

gcloud run deploy $Service `
    --project=$Project --region=$Region `
    --image="${image}:$short" `
    --no-traffic --tag="sha-$short" `
    --allow-unauthenticated `
    --memory=512Mi --cpu=1 --min-instances=0 --max-instances=5 --timeout=300 `
    --set-secrets="$secrets" `
    --set-env-vars="PUBLIC_APP_URL=https://smartweb.selectionaim.com,GCS_BUCKET=$Bucket,GCS_PUBLIC_BASE=$CdnBase,AUTH_MODE=dual,FIREBASE_PROJECT_ID=$Project,ENVIRONMENT=production,RUN_DB_SEED=0"
if ($LASTEXITCODE -ne 0) { throw "gcloud run deploy failed" }

Write-Host "Verifying tagged revision..." -ForegroundColor Cyan
$tagUrl = gcloud run services describe $Service --project=$Project --region=$Region --format=json |
    ConvertFrom-Json | Select-Object -ExpandProperty status | Select-Object -ExpandProperty traffic |
    Where-Object { $_.tag -eq "sha-$short" } | Select-Object -ExpandProperty url
$ok = $false
for ($i = 0; $i -lt 20; $i++) {
    try {
        $resp = Invoke-RestMethod -Uri "$tagUrl/ready" -TimeoutSec 5
        if ($resp.status -eq "ready") { $ok = $true; break }
    } catch { }
    Start-Sleep -Seconds 3
}
if (-not $ok) { throw "Candidate revision failed /ready - traffic NOT shifted" }

gcloud run services update-traffic $Service --project=$Project --region=$Region --to-latest --quiet
firebase deploy --only hosting --project $Project
Write-Host "Deployed: https://smartweb.selectionaim.com" -ForegroundColor Green
