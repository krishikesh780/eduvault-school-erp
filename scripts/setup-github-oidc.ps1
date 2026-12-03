#requires -Version 5.1
<#
.SYNOPSIS
    One-time, idempotent setup of GitHub Actions -> GCP Workload Identity Federation.
    No service-account JSON keys are created or downloaded.

.DESCRIPTION
    Creates (or reuses):
      * service account  github-deployer@<project>.iam.gserviceaccount.com
      * WIF pool         github
      * WIF provider     github-oidc  (only tokens from the given repo)
    Grants the deploy roles and prints the two GitHub secrets + five variables.

.EXAMPLE
    .\scripts\setup-github-oidc.ps1
#>
param(
    [string]$Project = "eduvault-school-erp",
    [string]$Repo = "krishikesh780/eduvault-school-erp",
    [string]$Pool = "github",
    [string]$Provider = "github-oidc",
    [string]$SaName = "github-deployer"
)

$ErrorActionPreference = "Stop"

function Invoke-Gcloud {
    param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Args)
    $prev = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $output = & gcloud @Args 2>&1
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prev
    }
    $output | ForEach-Object { Write-Host $_ }
    if ($code -ne 0) { throw "gcloud $($Args -join ' ') failed (exit $code)" }
}

function Test-Gcloud {
    param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Args)
    $prev = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        & gcloud @Args 2>&1 | Out-Null
        return ($LASTEXITCODE -eq 0)
    } finally {
        $ErrorActionPreference = $prev
    }
}

Write-Host "==> Project $Project (repo $Repo)" -ForegroundColor Cyan

Write-Host "==> Enabling required APIs" -ForegroundColor Cyan
Invoke-Gcloud services enable iamcredentials.googleapis.com sts.googleapis.com `
    run.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com `
    cloudbuild.googleapis.com --project=$Project

$projectNumber = (& gcloud projects describe $Project --format="value(projectNumber)").Trim()
if (-not $projectNumber) { throw "Could not resolve project number for $Project" }
$saEmail = "$SaName@$Project.iam.gserviceaccount.com"

Write-Host "==> Service account $saEmail" -ForegroundColor Cyan
if (-not (Test-Gcloud iam service-accounts describe $saEmail --project=$Project)) {
    Invoke-Gcloud iam service-accounts create $SaName `
        --display-name="GitHub Actions deployer" --project=$Project
}

$roles = @(
    "roles/run.developer",
    "roles/iam.serviceAccountUser",
    "roles/artifactregistry.writer",
    "roles/artifactregistry.admin",
    "roles/artifactregistry.reader",
    "roles/cloudbuild.builds.editor",
    "roles/secretmanager.secretAccessor",
    "roles/firebasehosting.admin",
    "roles/firebase.viewer",
    "roles/storage.admin"
)
foreach ($role in $roles) {
    Write-Host "    grant $role" -ForegroundColor DarkGray
    Invoke-Gcloud projects add-iam-policy-binding $Project `
        --member="serviceAccount:$saEmail" --role=$role --condition=None --quiet
}

Write-Host "==> Workload Identity pool $Pool" -ForegroundColor Cyan
if (-not (Test-Gcloud iam workload-identity-pools describe $Pool --location=global --project=$Project)) {
    Invoke-Gcloud iam workload-identity-pools create $Pool `
        --location=global --display-name="GitHub Actions" --project=$Project
}

Write-Host "==> OIDC provider $Provider (repo-restricted)" -ForegroundColor Cyan
if (-not (Test-Gcloud iam workload-identity-pools providers describe $Provider `
        --location=global --workload-identity-pool=$Pool --project=$Project)) {
    Invoke-Gcloud iam workload-identity-pools providers create-oidc $Provider `
        --location=global --workload-identity-pool=$Pool --project=$Project `
        --display-name="GitHub OIDC" `
        --issuer-uri="https://token.actions.githubusercontent.com" `
        --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.repository_owner=assertion.repository_owner,attribute.ref=assertion.ref" `
        --attribute-condition="assertion.repository == '$Repo'"
}

Write-Host "==> Allow only $Repo to impersonate the deployer SA" -ForegroundColor Cyan
$principal = "principalSet://iam.googleapis.com/projects/$projectNumber/locations/global/workloadIdentityPools/$Pool/attribute.repository/$Repo"
Invoke-Gcloud iam service-accounts add-iam-policy-binding $saEmail `
    --project=$Project --role="roles/iam.workloadIdentityUser" `
    --member=$principal --condition=None --quiet

$providerPath = "projects/$projectNumber/locations/global/workloadIdentityPools/$Pool/providers/$Provider"

Write-Host ""
Write-Host "================ GitHub repository configuration ================" -ForegroundColor Green
Write-Host "Settings -> Secrets and variables -> Actions"
Write-Host ""
Write-Host "SECRETS" -ForegroundColor Yellow
Write-Host "  GCP_WORKLOAD_IDENTITY_PROVIDER = $providerPath"
Write-Host "  GCP_SERVICE_ACCOUNT           = $saEmail"
Write-Host ""
Write-Host "VARIABLES" -ForegroundColor Yellow
Write-Host "  GCP_PROJECT   = $Project"
Write-Host "  GCP_REGION    = asia-south1"
Write-Host "  SERVICE_NAME  = eduvault-api"
Write-Host "  AR_REPO       = eduvault"
Write-Host "  AR_HOST       = asia-south1-docker.pkg.dev"
Write-Host "  PROD_URL      = https://smartweb.selectionaim.com"
Write-Host "================================================================" -ForegroundColor Green
