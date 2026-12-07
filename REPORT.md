# Assignment 2 delivery report

**Status as of 2026-12-07:** the two-service implementation runs locally with
`docker compose up --build` and both `/health` endpoints return OK against real
SQL Server containers. Azure resources for SQL databases, Container Apps, static
website storage, and the GitHub OIDC identity are provisioned in `rg-nikita`.
Main-branch CD has not yet been executed against Azure, so live health evidence,
workflow run links, and staged migration before/after snapshots remain outstanding.

## Requirements and evidence

| Area | Current evidence | Status |
|---|---|---|
| Habits and insights split | Separate Flask services, databases, Dockerfiles; insights calls `GET /habits/{id}/public` | Implemented; locally verified |
| SQL Server and migrations | Compose `db/init.sql`; Azure DBs `…-habits-db` / `…-insights-db`; separate logins; isolation proven | Azure SQL provisioned; app migrations apply on service startup |
| Static UI | Responsive original-style dashboard in `ui/` | Locally verified via Compose nginx on `:8080` |
| Partial failure | Insights returns 503 JSON when habits is unavailable; UI shows retry messaging | Covered by tests; Compose stop/start path available for screenshots |
| CI/CD | `images.yml`: tests, coverage gate, OpenAPI/system schema, SHA images, OIDC deploy gated by `AZURE_DEPLOY_ENABLED` | Ready; first successful Azure CD run still pending |
| Azure resources | SQL server, two DBs, env, two apps, storage `ndjandjgavaieu2024ui`, identity | Provisioned; placeholder hello-world images until first deploy |
| System description | `system.yaml` rewritten for student/prefix/public_url/services shape | Validates against repository `system.schema.json` |
| Migration evidence on Azure | Migration 002 backfills color | Needs staged 001→data→002 deploy for before/after screenshots |
| Naming deviations | RG `rg-nikita`; SQL server `…-sql-belgiumcentral`; plain serverless (no free offer in Belgium Central) | Documented in ADR-8 |

## Architecture

```text
Browser → Azure Storage static website (ui/)
        → HTTPS → habits Container App  → habits Azure SQL DB
        → HTTPS → insights Container App → insights Azure SQL DB
                         └─HTTP─→ habits /habits/{id}/public
```

Locally, Compose replaces Container Apps with service containers and nginx, and
uses one SQL Server container with two databases created by `db/init.sql`.

## Local verification (2026-12-07)

- `docker compose up --build` succeeded after SQL SA password met complexity policy.
- `GET http://localhost:8001/health` and `GET http://localhost:8002/health` returned OK.
- Earlier local pytest: 41 passed, ~89% total coverage, Ruff/mypy/OpenAPI checks green.

## Azure resources (provisioned)

| Resource | Name |
|---|---|
| Resource group | `rg-nikita` |
| SQL server | `ndjandjgava-ieu2024-sql-belgiumcentral` |
| Databases | `ndjandjgava-ieu2024-habits-db`, `ndjandjgava-ieu2024-insights-db` |
| Container Apps env | `ndjandjgava-ieu2024-env` |
| Container Apps | `ndjandjgava-ieu2024-habits`, `ndjandjgava-ieu2024-insights` |
| Static website | `https://ndjandjgavaieu2024ui.z50.web.core.windows.net/` |
| OIDC identity | `ndjandjgava-ieu2024-github` |

## Still required before tagging `submission`

1. Merge to `main`, make GHCR packages public, set `AZURE_DEPLOY_ENABLED=true`, redeploy.
2. Record live UI/API URLs, workflow run link, and `/health` JSON with commit SHA.
3. Capture migration before/after evidence if the rubric requires it (001-only → data → 002).
4. Grant the professor Reader on `rg-nikita` once their Object ID is known.
5. If the course-provided `system.schema.json` differs from the repository copy, replace and re-validate before the tagged commit.

## AI disclosure

AI assistance (Cursor) was used for Azure CLI guidance, deployment workflow/runbook
text, documentation updates, and troubleshooting Docker Desktop disk relocation.
Commands that change Azure were run by the student in local PowerShell. Secrets
were never pasted into chat. Details are in `AI_USAGE.md`.
