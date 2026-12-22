# CI/CD — One-Click Deploy (EduVault School ERP)

Production: **Cloud Run** (`eduvault-api`, `asia-south1`) + **Firebase Hosting** (`smartweb.selectionaim.com`).
The frontend is built **inside** the Docker image and served by FastAPI, so one image ships both SPA and API.

```mermaid
flowchart LR
    dev[Developer push / button] --> ci{CI gate<br/>ruff · pytest · vite build}
    ci -->|red| stop[Stop — no deploy]
    ci -->|green| build[Buildx image<br/>tag = git SHA]
    build --> ar[(Artifact Registry)]
    ar --> migrate[Cloud Run job<br/>alembic upgrade head]
    migrate -->|fail| stop
    migrate -->|ok| canary[Deploy revision<br/>--no-traffic --tag=sha-xxxxxxx]
    canary --> probe{/ready on tag URL}
    probe -->|fail| keep[Traffic stays on old revision]
    probe -->|ok| shift[Shift 100% traffic]
    shift --> verify{Public /ready}
    verify -->|fail| rb[Auto rollback to previous revision]
    verify -->|ok| live[smartweb.selectionaim.com]
```

## 1. Repository secrets and variables

Set in **GitHub → Settings → Secrets and variables → Actions**.

| Kind | Name | Value |
|---|---|---|
| Secret | `GCP_WORKLOAD_IDENTITY_PROVIDER` | `projects/<project-number>/locations/global/workloadIdentityPools/github/providers/github-oidc` |
| Secret | `GCP_SERVICE_ACCOUNT` | `github-deployer@<your-gcp-project>.iam.gserviceaccount.com` |
| Variable | `GCP_PROJECT` | `<your-gcp-project>` |
| Variable | `GCP_REGION` | `asia-south1` |
| Variable | `SERVICE_NAME` | `eduvault-api` |
| Variable | `AR_REPO` | `eduvault` |
| Variable | `AR_HOST` | `asia-south1-docker.pkg.dev` |
| Variable | `PROD_URL` | `https://smartweb.selectionaim.com` |
| Variable | `GCS_BUCKET` | `eduvault-uploads` |
| Variable | `GCS_PUBLIC_BASE` | `https://storage.googleapis.com/eduvault-uploads` (optional; set a CDN host to move image bytes off Cloud Run) |
| Secret | `SMOKE_SCHOOL_EMAIL` | Tenant account email used by post-deploy smoke tests |
| Secret | `SMOKE_SCHOOL_PASSWORD` | Tenant account password used by post-deploy smoke tests |
| Secret | `SMOKE_ADMIN_EMAIL` | Super Admin email used by post-deploy smoke tests |
| Secret | `SMOKE_ADMIN_PASSWORD` | Super Admin password used by post-deploy smoke tests |
| Secret | `SMOKE_TENANT_PASSWORD` | Throwaway tenant password used by the design-request smoke test (optional) |

Generate the OIDC provider + service account (idempotent, no JSON keys):

```powershell
.\scripts\setup-github-oidc.ps1
```

## 2. First-time setup (once)

```powershell
# 1. workflows scope is required to push .github/workflows/*
gh auth refresh -s workflow

# 2. create the private repo and push the first commit
gh repo create <github-owner>/<repo> --private --source . --remote origin --push

# 3. OIDC + paste the printed secrets/variables into GitHub
.\scripts\setup-github-oidc.ps1

# 4. ONE TIME ONLY: tell Alembic the existing production DB is already at baseline
#    (run with the production DATABASE_URL)
cd backend
alembic stamp head
```

> Step 4 is mandatory **before** the first pipeline run, otherwise the migration job tries to
> re-create tables that already exist.

## 3. Usage

**Automatic:** push to `main` touching `backend/`, `frontend/`, `Dockerfile` or hosting config.

**One-click button:** GitHub → Actions → **Deploy Production** → *Run workflow*
(optional inputs: `skip_tests`, `image_tag` to redeploy an existing tag).

**From a laptop:**

```powershell
.\deploy-cloudrun.ps1                 # trigger CI deploy and watch it
.\deploy-cloudrun.ps1 -SkipTests      # emergency, bypass the gate
.\deploy-cloudrun.ps1 -Local          # build/push/deploy locally, no CI
```

### Staging is currently disabled

`deploy.yml` contains three staging jobs (`staging-migrate`, `staging-deploy`,
`staging-smoke`), but they are gated on the `STAGING_SERVICE_NAME` repository variable. That
variable is **not set**, and no `STAGING_DATABASE_URL` secret exists, so all three jobs are
**skipped** and every push goes straight from the build to the production migration.

The only thing standing between `main` and production is the `production` GitHub environment
approval. Do not assume a staging run validated a release. To enable staging:

1. Create a staging database and add its connection string as the `STAGING_DATABASE_URL` secret.
2. Add the `STAGING_SERVICE_NAME` variable (e.g. `eduvault-api-staging`).
3. Optionally add `STAGING_URL` for the smoke step.

Once set, the jobs run automatically and `migrate` refuses to reach production unless all three
succeeded.

## 4. Rollback

```powershell
.\deploy-cloudrun.ps1 -Rollback eduvault-api-00042-abc
# or: Actions -> Rollback -> Run workflow -> revision
```

`deploy.yml` also rolls back **automatically** when the public `/ready` check fails after the
traffic shift.

Rollback only works while the target revision's image still exists. Revisions created before
2026-12-11 keep their digests in the registry history but their images were deleted by an
earlier age-based retention rule, so rolling back that far fails with `image not found`. From
now on retention is count-based (section 9) so the newest 10 revisions stay rollback-able.

## 5. Adding a database migration

```powershell
cd backend
alembic revision --autogenerate -m "add_xyz_column"
# review the generated file in backend/alembic/versions/
alembic upgrade head            # apply locally
```

Commit the migration. The pipeline runs `alembic upgrade head` in the `eduvault-migrate`
Cloud Run job **before** the new revision receives any traffic; a failed migration stops the
deploy and leaves production untouched.

## 6. Health endpoints

| Endpoint | Purpose | Status |
|---|---|---|
| `/health` | liveness, cheap | always 200 |
| `/ready` | readiness, hits the DB | 200 `{"status":"ready"}` / **503** when the DB is down |

Cloud Run's `HEALTHCHECK` and the deploy gate both use `/ready`.

## 7. Boot-time behaviour change

`init_db()` no longer runs inline `ALTER TABLE` statements (they raced across instances and
caused an outage) and no longer seeds demo data unless `RUN_DB_SEED=1`.

* Local dev: SQLite keeps `create_all` + seeding automatic.
* Production: `RUN_DB_SEED=0`, schema owned by Alembic, `SECRET_KEY` required
  (`ENVIRONMENT=production` raises at startup if it is missing).

## 8. Live production state

| Item | Value |
|---|---|
| Repo | `<github-owner>/<repo>` |
| WIF provider | `projects/<project-number>/locations/global/workloadIdentityPools/github/providers/github-oidc` |
| Deployer SA | `github-deployer@<your-gcp-project>.iam.gserviceaccount.com` |
| Artifact Registry | `asia-south1-docker.pkg.dev/<your-gcp-project>/eduvault` (keep 10 newest, drop untagged >1d) |
| Migration job | `eduvault-migrate` |
| Backup job | `eduvault-backup` (redeployed on the current digest by every release) |
| App | `https://smartweb.selectionaim.com` → `eduvault-api` (`asia-south1`) |

`cloud-run-source-deploy` (the repo Cloud Build created on the first `gcloud run deploy
--source`) was deleted. It held 961 MB of images that nothing served. Do not recreate it: every
deploy path in this repo builds from the root `Dockerfile` and pushes to `eduvault`.

**Branch protection** on `main` is not enabled: GitHub requires Pro/Team for protected branches
on private repos (API returns 403). Enable it once the plan is upgraded — require the `CI`
status check and disallow direct pushes.

## 9. Artifact Registry retention

The policy lives in [deploy/artifact-cleanup.json](../deploy/artifact-cleanup.json) and the
pipeline re-applies it on every run, so a recreated repository never comes back unbounded.

| Policy | Effect |
|---|---|
| `keep-10-recent` | keeps the 10 newest versions (matches the 10 Cloud Run revisions kept by `prune`) |
| `delete-untagged-1d` | drops untagged manifests after a day |

There is deliberately **no age-based rule**. An earlier `delete-older-than-7d` rule ran while 10
Cloud Run revisions still pinned those digests and deleted 8 of them, which silently broke
rollback for those revisions. Retention must be driven by *count* only, so the newest 10 images
always cover the newest 10 revisions; the prune step keeps the two lists the same length.

```powershell
# Preview first: this must be a no-op on a healthy repo.
gcloud artifacts repositories set-cleanup-policies eduvault `
  --location=asia-south1 --project=<your-gcp-project> `
  --policy=deploy/artifact-cleanup.json --dry-run

# Then enforce for real.
gcloud artifacts repositories set-cleanup-policies eduvault `
  --location=asia-south1 --project=<your-gcp-project> `
  --policy=deploy/artifact-cleanup.json --no-dry-run
```

Policy files need the nested `"action": {"type": "KEEP"|"DELETE"}` form; a bare string is
rejected by `gcloud` with `Invalid action "KEEP"`.

## 10. Why deploys are fast now

| Change | Time saved |
|---|---|
| `ci.yml` no longer rebuilds the Docker image (it rebuilt the identical image that `deploy.yml` builds again) | 4–6 min |
| Gate (`ruff` + `pytest`) runs **in parallel** with the image build instead of before it | 2–3 min |
| Frontend `npm ci` + `vite build` skipped in the gate — the image build already compiles the SPA | ~2 min |
| BuildKit cache mounts for npm and pip/uv (`--mount=type=cache`) | 1–3 min on local + repeated builds |
| `uv pip install` instead of `pip install` for the 60-package lock | ~40–60 s |
| Deploy by image **digest** instead of mutable tag (no implicit `latest` pull) | seconds + immutability |
| `npx firebase-tools@13` instead of a global install, and only when hosting files changed | ~1 min |
| `--cpu-boost` on the new revision | faster startup during the `/ready` probe (free) |

**Cost note:** nothing added here is paid. `cpu-boost` is free, uv/npx/cache mounts are free,
and removing the duplicate CI image build *saves* GitHub Actions minutes. The one paid option is
a warm instance: set the repo variable `CLOUD_RUN_MIN_INSTANCES=1` only if you accept the
always-on Cloud Run charge (~$30–50/month at 1 vCPU / 512 MiB in `asia-south1`). Default is `0`
(scale to zero, no idle cost), so no new billing is triggered.

Cross-run build reuse comes from the GitHub Actions layer cache (`cache-from: type=gha`);
the BuildKit cache mounts help repeated and local builds.

Critical path is now: `checkout → buildx (cached) → push → migrate → canary /ready → traffic shift`
with the CI gate racing the build in parallel.


## 11. Custom client domains (automatic)

Saving a client domain in **Super Admin ? Clients ? Domain** now registers the hostname with
Cloud Run's `domainmappings` API: Google maps it to this service and issues a managed SSL cert.
No `gcloud` step per client.

One-time IAM + DNS prerequisites:

1. Runtime service account needs `run.domainmappings.get|create|delete`
   (or `roles/run.admin`):
   ```bash
   gcloud projects add-iam-policy-binding <your-gcp-project> \
     --member="serviceAccount:<RUNTIME_SA>" --role="roles/run.admin"
   ```
2. Cloud Run env (already set by `deploy.yml`):
   `GCP_PROJECT_ID`, `GCP_RUN_SERVICE`, `GCP_RUN_REGION`, `DOMAIN_MAPPING_ENABLED=true`.
3. Clients point at Google's records, which the panel generates automatically:
   `A @` ? `216.239.32.21`, `216.239.36.21`, `216.239.38.21`;
   `CNAME www` ? `ghs.googlehosted.com`; plus the `_smartweb.<domain>` TXT ownership record.

`Sync hosting` in the Domain tab (POST `/website/admin/domain-mappings/reconcile`) re-registers
every client domain in one pass; `Re-check DNS` self-heals the current client.

Without the env vars the panel stays on DNS-only verification and reports `Mapping manual`
with the exact missing setting instead of failing.
