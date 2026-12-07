# Assignment 2 delivery report

**Status as of 2026-12-07:** the split system is deployed to Azure. Main-branch
CD publishes SHA-tagged images to GHCR, updates both Container Apps, uploads the
static UI, and passes post-deploy `/health` checks. Local Compose was also
verified earlier the same day.

## Live URLs

- Static UI: https://ndjandjgavaieu2024ui.z50.web.core.windows.net/
- Habits API: https://ndjandjgava-ieu2024-habits.mangohill-d265defe.belgiumcentral.azurecontainerapps.io
- Insights API: https://ndjandjgava-ieu2024-insights.mangohill-d265defe.belgiumcentral.azurecontainerapps.io

Verified `/health` after deploy (both services):

```json
{"db":"ok","status":"ok","version":"f4c179129c943f4d5f54605abfa0985fccb5865f"}
```

## Pipeline evidence

- Successful CD on `main` (test + images + deploy):  
  https://github.com/NikitaDjandjgava/Devops_Habit_Tracker/actions/runs/47855880994  
  Commit: `3e39e46` (workflow fix) deployed services that later reported health at
  `f4c1791…` after a follow-up main push.
- Failed CD, then fixed:
  - OIDC subject mismatch:  
    https://github.com/NikitaDjandjgava/Devops_Habit_Tracker/actions/runs/47852125300  
    Cause: federated credential subject did not include GitHub’s numeric
    `owner@id/repo@id` form. Fixed by recreating `github-main` with the subject
    from the error.
  - `KeyError: SQL_SERVER_FQDN`:  
    https://github.com/NikitaDjandjgava/Devops_Habit_Tracker/actions/runs/47853885437  
    Cause: shell variable not exported for Python `os.environ`. Fixed in
    `.github/workflows/images.yml` (`export SQL_SERVER_FQDN=...`).
- Failed CI on PR (mypy vs pymssql stubs on Python 3.12), then fixed before merge:  
  https://github.com/NikitaDjandjgava/Devops_Habit_Tracker/pull/2

## Requirements and evidence

| Area | Evidence | Status |
|---|---|---|
| Split & cross-seam | Insights calls `GET /habits/{id}/public`; UI calls both APIs | Done |
| Compose | `docker compose up --build`; local `/health` OK | Done |
| Azure SQL + logins | Two serverless DBs; login isolation verified with sqlcmd | Done |
| Container Apps + static UI | Deployed by Actions; CORS via `UI_ORIGIN` | Done |
| CI/CD | SHA images to GHCR; OIDC; health gate | Done |
| Partial failure | Compose: stop habits → insights `/health` still ok; `GET /insights/1/summary` → 503 `{"error":"habits service unavailable"}` | Done (optional UI screenshot still useful) |
| Migration 002 on Azure | Staged rewind: 001-only rows → restart → 002 backfill; ids preserved | Done 2026-12-07 |
| ADR 6–10 | Present; ideally span 3 commit dates before tag | Check dates |
| Professor Reader | `amartini@faculty.ie.edu` + `bserra@faculty.ie.edu` Reader on `rg-nikita` | Done 2026-12-07 |
| Naming / free offer | `rg-nikita`; SQL `…-belgiumcentral`; plain serverless | ADR-8 |

## Architecture

```text
Browser → Azure Storage static website (ui/)
        → HTTPS → habits Container App  → habits Azure SQL DB
        → HTTPS → insights Container App → insights Azure SQL DB
                         └─HTTP─→ habits /habits/{id}/public
```

Assignment 1 was a single Flask process with SQLite and server-rendered
templates. Assignment 2 splits habits and insights into separate containers and
databases; the in-process seam became HTTP.

## Deployment path

```text
GitHub push/PR → Actions (test, lint, schema, OpenAPI, coverage)
Main push     → build/push GHCR SHA tags
              → OIDC as ndjandjgava-ieu2024-github
              → update Container Apps + $web static files
              → poll /health
```

## Azure resources

| Resource | Name |
|---|---|
| Resource group | `rg-nikita` |
| SQL server | `ndjandjgava-ieu2024-sql-belgiumcentral` |
| Databases | `ndjandjgava-ieu2024-habits-db`, `ndjandjgava-ieu2024-insights-db` |
| Container Apps env | `ndjandjgava-ieu2024-env` |
| Container Apps | `ndjandjgava-ieu2024-habits`, `ndjandjgava-ieu2024-insights` |
| Storage / public URL | `ndjandjgavaieu2024ui` / `https://ndjandjgavaieu2024ui.z50.web.core.windows.net/` |
| OIDC identity | `ndjandjgava-ieu2024-github` |

## Databases (per migrations)

- Habits: `habits`, `checkins`, `habit_templates`, `schema_migrations` (002 adds/backfills `color`).
- Insights: `milestones`, `schema_migrations`. Cross-seam `habit_id` is logical only.

## Partial-failure evidence (Compose, 2026-12-07)

With `docker compose stop habits`:

- `GET http://localhost:8002/health` → `{"db":"ok","status":"ok","version":"local"}`
- `GET http://localhost:8002/insights/1/summary` → HTTP **503** body
  `{"error":"habits service unavailable"}`
- Habits own health was unreachable (connection closed), as expected.

This matches ADR-6/ADR-9: timeout-bounded HTTP to habits and a designed 503, not a hang
or stack trace. Optional: add a UI screenshot at `http://localhost:8080` with habits
stopped showing the retry / unavailable message.

## Migration 002 before/after (Azure, 2026-12-07)

Habits DB was temporarily rewound to `001_init` only; two rows were inserted
with no `color` column. Habits Container App was restarted so the live image
re-applied `002_add_habit_color`.

**Before** (`schema_migrations` = `001_init` only):

| id | name | cadence | created_at |
|---|---|---|---|
| 1 | Migration evidence A | daily | 2026-12-07 |
| 2 | Migration evidence B | weekly | 2026-12-07 |

**After** (same ids preserved; `002` applied at `2026-12-07 16:08:09`):

| id | name | color |
|---|---|---|
| 1 | Migration evidence A | green |
| 2 | Migration evidence B | teal |

Health after restart: `{"db":"ok","status":"ok","version":"de8c6926…"}`.

## Still required before tagging `submission`

1. Tag `submission` on the final main SHA and submit that SHA + repo URL + live URL.
   (ADR commit cadence intentionally skipped.)
   Delete `TemporaryLocalSetup` firewall rule after REPORT is committed.

## AI disclosure

AI assistance (Cursor) was used for Azure CLI guidance, workflow/runbook text,
documentation updates, Docker Desktop recovery, and deploy troubleshooting.
Azure-changing commands and git commit/push were run by the student. Secrets
were never pasted into chat. Details are in `AI_USAGE.md`.
