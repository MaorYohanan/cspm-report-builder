# CSPM Report Builder — Production Deployment Guide

> **Keep this file up to date.** Any infrastructure change (new env var, new service dependency, schema change, new GCS feature) must be reflected here before merging to `main`.

---

## Architecture Overview

| Component | Dev (local) | Production (GCP) |
|-----------|-------------|------------------|
| **Runtime** | `python app.py` or Docker | Cloud Run |
| **Database** | SQLite (`instance/app.db`) | Cloud SQL — PostgreSQL |
| **File storage** | Local disk (`uploads/`) | Google Cloud Storage (GCS) |
| **PDF rendering** | Playwright (local Chromium) | Playwright inside the container |
| **Auth** | Static `APP_TOKEN` bearer | Google OAuth + RBAC (Milestone 1.4) |

---

## First Deploy — Step-by-Step

### Prerequisites
- GCP project created
- Cloud Run API enabled
- Cloud SQL (PostgreSQL) instance created and accessible
- Artifact Registry repository for the Docker image
- Service account for Cloud Run with these roles:
  - `Cloud SQL Client`
  - `Storage Object Creator` / `Storage Object Viewer` (when GCS is enabled, Milestone 1.3)

---

### 1. Build and push the Docker image

```bash
# From the project root
gcloud builds submit --tag gcr.io/YOUR_PROJECT/cspm-report-builder:latest
# or with Artifact Registry:
docker build -t REGION-docker.pkg.dev/YOUR_PROJECT/REPO/cspm-report-builder:latest .
docker push REGION-docker.pkg.dev/YOUR_PROJECT/REPO/cspm-report-builder:latest
```

> **BL-40 (XLSX export):** `requirements.txt` now includes `openpyxl>=3.1,<3.2`. The Docker image must be rebuilt (and redeployed) for `/api/export/xlsx` to work; an old image returns an export error for XLSX only.

---

### 2. Create the PostgreSQL database and user

Connect to your Cloud SQL instance and run:

```sql
CREATE DATABASE cspm;
CREATE USER cspm_user WITH PASSWORD 'your-strong-password';
GRANT ALL PRIVILEGES ON DATABASE cspm TO cspm_user;
```

---

### 3. Create the database tables (first deploy only)

Tables are NOT auto-created in production (by design). Run this once against your Cloud SQL instance:

```bash
DATABASE_URL="postgresql+psycopg2://cspm_user:password@/cspm?host=/cloudsql/PROJECT:REGION:INSTANCE" \
python -c "
from app import app
from backend.database import db
import backend.models
with app.app_context():
    db.create_all()
print('Tables created.')
"
```

> **Note:** After Milestone 1.1 you can run this locally with the Cloud SQL Auth Proxy, or from a Cloud Run job.

---

### 4. (Optional) Set up Google OAuth

If you want login authentication instead of (or in addition to) the `APP_TOKEN` bearer:

#### 4a. Configure the OAuth consent screen
1. Go to **GCP Console → APIs & Services → OAuth consent screen**
   `https://console.cloud.google.com/apis/auth/consent`
2. User type: **Internal** (restricts login to your Google Workspace org — recommended)
3. Fill in app name and support email, leave scopes as defaults (`openid`, `email`, `profile`)
4. Save

#### 4b. Create OAuth credentials
1. Go to **GCP Console → APIs & Services → Credentials**
   `https://console.cloud.google.com/apis/credentials`
2. Click **+ CREATE CREDENTIALS → OAuth 2.0 Client ID**
3. Application type: **Web application**
4. Under **Authorized redirect URIs** add:
   - `http://localhost:8080/auth/callback` (local dev)
   - `https://YOUR_CLOUD_RUN_URL/auth/callback` (production)
5. Click **Create** — copy the **Client ID** and **Client Secret** from the dialog

#### 4c. Generate a session secret key
```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

#### 4d. Set the env vars
Add to your `.env` (dev) or Cloud Run env vars (prod):
```
GOOGLE_CLIENT_ID=123456789-abcdef.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=GOCSPX-xxxxxxxxxxxxx
ALLOWED_DOMAIN=yourcompany.com          # leave empty to allow any Google account
INITIAL_ADMIN_EMAIL=your@yourcompany.com  # auto-granted Admin on first login
SECRET_KEY=<output from step 4c>
```

> **Internal vs External:** Internal consent screen (Google Workspace only) blocks non-org accounts at Google's level. External allows any Google account — `ALLOWED_DOMAIN` is then your only gate. Use Internal if your whole team has company Google accounts.

---

### 5. Deploy to Cloud Run

```bash
gcloud run deploy cspm-report-builder \
  --image REGION-docker.pkg.dev/YOUR_PROJECT/REPO/cspm-report-builder:latest \
  --platform managed \
  --region REGION \
  --allow-unauthenticated \
  --add-cloudsql-instances PROJECT:REGION:INSTANCE \
  --set-env-vars "
    DATABASE_URL=postgresql+psycopg2://cspm_user:password@/cspm?host=/cloudsql/PROJECT:REGION:INSTANCE,
    SECRET_KEY=your-generated-secret-key,
    GEMINI_API_KEY=your-gemini-key,
    WIZI_CLIENT_ID=your-wiz-client-id,
    WIZI_CLIENT_SECRET=your-wiz-client-secret,
    WIZI_AUTH_URL=https://auth.app.wiz.io/oauth/token,
    WIZI_API_URL=https://api.il1.app.wiz.io/graphql,
    APP_TOKEN=your-strong-random-token,
    GOOGLE_CLIENT_ID=your-google-client-id,
    GOOGLE_CLIENT_SECRET=your-google-client-secret,
    ALLOWED_DOMAIN=yourcompany.com,
    INITIAL_ADMIN_EMAIL=your@email.com,
    RATE_LIMIT_MAX=30,
    RATE_LIMIT_WINDOW=60
  "
```

> **Security:** Store secrets in Secret Manager and reference them with `--set-secrets` instead of plain `--set-env-vars` for production.

---

### 6. Migrate existing data (if upgrading from JSON-file storage)

If you have existing products in `uploads/products/` from the old version, migrate them once:

```bash
# Option A: run locally against Cloud SQL via Auth Proxy
cloud-sql-proxy PROJECT:REGION:INSTANCE &
DATABASE_URL="postgresql+psycopg2://cspm_user:password@127.0.0.1:5432/cspm" \
python -m backend.migration.migrate_json_to_db

# Option B: copy the uploads/ dir into the container and run the script there
```

---

## Environment Variables Reference

| Variable | Required | Description |
|----------|----------|-------------|
| `DATABASE_URL` | Yes (prod) | PostgreSQL connection string. Leave empty for SQLite dev. |
| `SECRET_KEY` | Yes (prod) | Flask session signing key. Generate: `python -c "import secrets; print(secrets.token_hex(32))"` |
| `GEMINI_API_KEY` | No | Enables AI executive summary features. |
| `WIZI_CLIENT_ID` | No | Wiz service account client ID. |
| `WIZI_CLIENT_SECRET` | No | Wiz service account secret. |
| `WIZI_AUTH_URL` | No | Wiz OAuth token URL. |
| `WIZI_API_URL` | No | Wiz GraphQL API URL. |
| `APP_TOKEN` | Recommended | Bearer token protecting all API endpoints. **In OAuth mode this token bypasses all role checks and grants implicit admin access on every route — treat it as a root credential, store it in Secret Manager, and rotate it if ever exposed.** Every use is logged at WARNING level for audit. |
| `RATE_LIMIT_MAX` | No | Max POST/DELETE/PATCH requests per window per IP (default 30). |
| `RATE_LIMIT_WINDOW` | No | Rate limit window in seconds (default 60). |
| `CLEANUP_DAYS` | No | Delete output files older than N days (default 30). |
| `FLASK_DEBUG` | No | Set to `1` for human-readable logs in dev (default: JSON). |
| `GUNICORN_WORKERS` | No | Number of Gunicorn worker processes (default 1). |
| `GUNICORN_THREADS` | No | Threads per worker (default 4). |
| `GOOGLE_CLIENT_ID` | No | Google OAuth client ID. If set, the sign-in page also offers "Sign in with Google" (sign-in itself is always required, see Local password sign-in). |
| `AUTH_DISABLED` | No | `1` = sign-in OFF, everyone is treated as admin. **For the test suite and local check scripts only**; the app refuses to start with it when `DATABASE_URL` is set. Never set it in a deployment. |
| `GOOGLE_CLIENT_SECRET` | No | Google OAuth client secret. |
| `ALLOWED_DOMAIN` | No | Restrict OAuth login to this email domain (e.g. `company.com`). Empty = any Google account. |
| `INITIAL_ADMIN_EMAIL` | No | When the Users table is empty, only this email may claim the bootstrap Admin slot. Other emails are rejected until this person logs in first and adds them via the UI. Has no effect once the table has any users. |
| `GCS_BUCKET_NAME` | No | Reserved — not yet used (evidence stored as base64 in DB). |

---

## Schema Changes (after first deploy)

The app **never** auto-migrates in production. After any model change:

1. Write an Alembic migration (or write raw `ALTER TABLE` SQL manually)
2. Apply it to Cloud SQL before deploying the new image
3. Deploy the new image

Alembic is set up (`alembic.ini`, `migrations/`); it reads the database from the app's `DATABASE_URL`
(or `instance/app.db` when unset). Existing databases that pre-date Alembic have no `alembic_version`
table — see BL-12 below for how to bring one in line.

### BL-12 — Temporary Action

Adds `product_memory_entries.consumed_at` and allows the new `source` value `temp_excepted`. (`consumed_at` is
present in the model and so must exist in the table, but the current logic does not write it: a temp entry is
consumed by deleting the row.)
**Without the new column the app fails on every Product Memory query** (`no such column: consumed_at`), so apply
this to Cloud SQL **before** deploying the new image. Take a backup first.

```sql
ALTER TABLE product_memory_entries DROP CONSTRAINT IF EXISTS ck_memory_source;
ALTER TABLE product_memory_entries
  ADD CONSTRAINT ck_memory_source CHECK (source IN ('excepted','deleted','temp_excepted'));
ALTER TABLE product_memory_entries ADD COLUMN IF NOT EXISTS consumed_at TIMESTAMP NULL;
```

Then record that the Alembic revisions are applied, so a later `alembic upgrade head` does not re-run them:

```bash
DATABASE_URL="postgresql+psycopg2://cspm_user:password@127.0.0.1:5432/cspm" python -m alembic stamp head
```

(Alternatively run `python -m alembic upgrade head` against the database instead of the raw SQL. Its first revision
drops `ck_memory_source` without `IF EXISTS`, so it fails if the constraint was never created.)

Local SQLite dev databases: stop the app, back up `app.db` **with** its `-wal` and `-shm` files, then run
`python -m alembic upgrade head`.

### Milestone 2.1 — Pipeline Dashboard

Before deploying this image, run the following on the Cloud SQL PostgreSQL instance:

```sql
ALTER TABLE products ADD COLUMN scan_frequency VARCHAR(20) NOT NULL DEFAULT 'quarterly';
```

### BL-16 — Audit Log

The `audit_events` table is created by Alembic revision `d16a1c4e8b52` (`python -m alembic upgrade head`); revision `e17b2d5f9a63` adds the nullable `source_ip` and `user_agent` columns.

Source IP: the audit log records the client IP. Behind a reverse proxy or load balancer it is only accurate when `TRUSTED_PROXY` is set (the first `X-Forwarded-For` entry is then used, the same rule as the rate limiter); otherwise the proxy's address is stored and a client-supplied `X-Forwarded-For` is ignored. With `TRUSTED_PROXY` the first `X-Forwarded-For` entry is client-controllable unless the proxy overwrites (not appends to) the header, so configure the proxy to overwrite it; the stored value is validated as an IP address (invalid values fall back to the socket address, else NULL). Behind Docker or WSL locally the IP will be the gateway address, not the real client.

Note: the log is append-only at the ORM level only (SQLAlchemy mapper listeners block update/delete). There is no database trigger and no `REVOKE`, so anyone with direct database access can still change or delete rows. In production, add DB-level protection, for example revoke `UPDATE`/`DELETE` on `audit_events` from the application's database role, or add a trigger that rejects them.

### Local password sign-in (2026-12-10)

Sign-in is always required: local email + password, plus Google when `GOOGLE_CLIENT_ID` is set. Alembic revision `a19d4f7b2c85` adds to `users`: `password_hash` (nullable, werkzeug scrypt), `must_change_password` (bool, default false), `failed_logins` (int, default 0), `locked_until` (nullable). Run `python -m alembic upgrade head` before deploying this version. Raw SQL equivalent:

```sql
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255) NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_logins INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMP NULL;
```

First admin (no user has a password yet, Google not configured): `python scripts/set_password.py you@company.com` inside the container (`docker exec -it <container> ...` / a Cloud Run job); it asks for the password twice and creates the user as admin when the users table is empty. Later users: an admin sets a temporary password in Admin > Users; the user must choose their own at the first sign-in. Passwords: 10-128 characters. 5 failed tries (sign-in or a wrong current password) lock an account for 15 minutes (an admin password reset unlocks it); a password change or reset ends the user's other sessions. A per-IP throttle (20 failures / 15 min, per process, address from `TRUSTED_PROXY` like the rate limiter) is advisory: it never refuses a correct password. Setting a password needs a signed-in admin (the `APP_TOKEN` bearer is refused). Backups (Admin > Backup) contain the password hashes: store them as securely as the database.

---

## The UI (React, `frontend/`) in the image
The image builds the UI in its own Node stage (`frontend-builder`: `npm ci` + `npm run build`, Node 22) and serves it at `/app/` (Flask route `serve_spa` in `app.py`); since the Phase 8 cutover (2026-12-06) `/` redirects to `/app/` and the old vanilla UI no longer exists in the tree. No new env var, no new GCP service, no schema change. The Node stage uses the same `./certs` handling as the Python stages (npm registry behind a TLS-inspecting proxy).

**Local Docker (`docker-compose.yml`): rebuild once.** The UI lives only in the image (`frontend/dist` is built in the Node stage and is not bind-mounted), and the compose file no longer mounts `./index.html`. After pulling the cutover run `docker compose up --build`; an old image has no `/app/` build and `/` would answer 503. Never leave a stale `./index.html:/app/index.html` mount in a private compose override: with the file gone Docker would create a directory of that name in the working tree.

Roll back by deploying the previous image tag (below) or, locally, by reverting the cutover commit (tag `ui-p8-pre-delete` is the last tree that still has the old UI).

## Rollback

To roll back to the previous image:

```bash
gcloud run deploy cspm-report-builder --image PREVIOUS_IMAGE_TAG --region REGION
```

Database schema changes that added columns are generally safe to leave in place during a rollback. Destructive changes (dropping columns/tables) should be applied only after the new code is confirmed stable.

## Docker build behind a TLS-inspecting proxy (e.g. Netskope)
If `pip install` / `playwright install` fail with `SSL: CERTIFICATE_VERIFY_FAILED ... self-signed certificate in certificate chain`, the network re-signs HTTPS traffic with a corporate root CA the build container does not trust. Put the root (and intermediate) CA as PEM `.crt` files in `./certs/` (git-ignored; export them from the Windows certificate store). The Dockerfile copies `certs/` into every stage (including the Node `frontend-builder` stage), runs `update-ca-certificates` and points pip, Python requests and Node (npm, Playwright) at the system bundle. With no `.crt` files in `certs/` it changes nothing, so CI / cloud builds are unaffected.
