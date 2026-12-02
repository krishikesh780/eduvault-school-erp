# CI/CD — One-Click Deploy (EduVault School ERP)

Production: **Cloud Run** (`eduvault-api`, `asia-south1`) + **Firebase Hosting** (`erp.selectionaim.com`).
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
    verify -->|ok| live[erp.selectionaim.com]
```

## 1. Repository secrets and variables

Set in **GitHub → Settings → Secrets and variables → Actions**.

| Kind | Name | Value |
|---|---|---|
| Secret | `GCP_WORKLOAD_IDENTITY_PROVIDER` | `projects/<num>/locations/global/workloadIdentityPools/github/providers/github-oidc` |
| Secret | `GCP_SERVICE_ACCOUNT` | `github-deployer@eduvault-school-erp.iam.gserviceaccount.com` |
| Variable | `GCP_PROJECT` | `eduvault-school-erp` |
| Variable | `GCP_REGION` | `asia-south1` |
| Variable | `SERVICE_NAME` | `eduvault-api` |
| Variable | `AR_REPO` | `eduvault` |
| Variable | `AR_HOST` | `asia-south1-docker.pkg.dev` |
| Variable | `PROD_URL` | `https://erp.selectionaim.com` |
| Variable | `GCS_BUCKET` | `eduvault-uploads` |

Generate the OIDC provider + service account (idempotent, no JSON keys):

```powershell
.\scripts\setup-github-oidc.ps1
```

## 2. First-time setup (once)

```powershell
# 1. workflows scope is required to push .github/workflows/*
gh auth refresh -s workflow

# 2. create the private repo and push the first commit
gh repo create krishikesh780/eduvault-school-erp --private --source . --remote origin --push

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

## 4. Rollback

```powershell
.\deploy-cloudrun.ps1 -Rollback eduvault-api-00042-abc
# or: Actions -> Rollback -> Run workflow -> revision
```

`deploy.yml` also rolls back **automatically** when the public `/ready` check fails after the
traffic shift.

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
| Repo | `github.com/krishikesh780/eduvault-school-erp` (private) |
| WIF provider | `projects/<project-number>/locations/global/workloadIdentityPools/github/providers/github-oidc` |
| Deployer SA | `github-deployer@eduvault-school-erp.iam.gserviceaccount.com` |
| Artifact Registry | `asia-south1-docker.pkg.dev/eduvault-school-erp/eduvault` (keep 15, delete >90d) |
| Migration job | `eduvault-migrate` |
| App | `https://erp.selectionaim.com` → `eduvault-api` (`asia-south1`) |

**Branch protection** on `main` is not enabled: GitHub requires Pro/Team for protected branches
on private repos (API returns 403). Enable it once the plan is upgraded — require the `CI`
status check and disallow direct pushes.

## 9. Artifact Registry retention

```powershell
gcloud artifacts repositories set-cleanup-policies eduvault `
  --location=asia-south1 --project=eduvault-school-erp `
  --policy=scripts/ar-cleanup-policy.json --no-dry-run
```

