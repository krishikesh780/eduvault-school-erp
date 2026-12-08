# Branch protection for `main` — run once per repository (needs admin on it).
#
#   gh auth login
#   pwsh scripts/setup-branch-protection.ps1 -Repo owner/name
#
# Required checks mirror the required jobs in .github/workflows/ci.yml. The
# aggregate `ci` job is the single required status: it fails when lint, unit,
# postgres-integration or frontend fails, so a renamed job does not silently
# unprotect main.
param(
  [Parameter(Mandatory = $true)][string]$Repo
)

$ErrorActionPreference = "Stop"

$checks = @(
  "ci"
)

$body = @{
  required_status_checks = @{
    strict   = $true             # branch must be up to date before merging
    contexts = $checks
  }
  enforce_admins             = $true  # no bypassing the gate, including admins
  required_pull_request_reviews = @{
    required_approving_review_count = 1
    dismiss_stale_reviews           = $true
    require_code_owner_reviews      = $true
  }
  restrictions               = $null  # no push allow-list: everyone goes through a PR
  required_linear_history    = $true
  allow_force_pushes         = $false
  allow_deletions            = $false
  required_conversation_resolution = $true
} | ConvertTo-Json -Depth 6

$body | Out-File -FilePath "$env:TEMP\branch-protection.json" -Encoding utf8

gh api --method PUT "repos/$Repo/branches/main/protection" `
  --input "$env:TEMP\branch-protection.json" | Out-Null

Write-Host "Protected main on $Repo: PR + 1 review (CODEOWNERS) + 'ci' check, linear history, no force-push."
Write-Host "Add required reviewers for the 'production' environment under Settings -> Environments."
