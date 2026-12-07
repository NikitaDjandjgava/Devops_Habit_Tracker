# Architecture Decision Records

<!-- Add entries as you make decisions, on at least 3 distinct commit dates.
     Exactly 5 entries in total: 1 framework, 2 domain seam, 3 schema, 4 testing, 5 not built. -->

## 1. Backend language/framework choice
Date: 2026-10-09
Status: Decided
Context: The app is a small JSON API with two domains, served by one process, for roughly 2,000 users. The assignment emphasizes simple, explainable code over clever framework abstractions.
Decision: Python with Flask and the standard-library `sqlite3` module.
Alternatives considered: Django, rejected because its ORM, admin, and auth features are not needed for a single-process habit tracker; FastAPI, rejected because its async typing and dependency injection add complexity without improving a simple SQLite-backed service.
Consequences: The app stays small and readable, and most of the logic is in pure functions and explicit SQL; the trade-off is that the Flask development server is not production-grade, but that is acceptable for Assignment 1.

Assignment 2 update (2026-11-24): Flask remains the API framework, but now runs as two independent containerized services under Gunicorn. SQL Server replaces SQLite for service storage. This preserves the team's existing Python skills while satisfying the service and database split; it does not claim that Azure deployment has been completed.

## 2. Domain scoping and seam between habits and insights
Date: 2026-10-11
Status: Decided
Context: The assignment requires two domains that are logically separable, and the insights domain must not become coupled to habits internals. We need a narrow seam that can still support future service boundaries in Assignment 2.
Decision: Keep all database reads and writes for habits in `habits/repository.py`, and expose only a small `habits/public.py` API for other domains. Insights imports only from that seam and never from `habits.repository` or `checkins` tables directly.
Alternatives considered: Having insights query `checkins` and `habits` tables directly, rejected because it creates hidden cross-domain coupling and makes later extraction into separate services harder; giving insights direct repository access, rejected because it breaks the “single seam” rule and makes the architecture harder to reason about.
Consequences: The project stays modular enough for the assignment, while the seam provides a clean future boundary for Assignment 2; the cost is that a few helper functions such as `habit_exists` and `current_streak` must be explicitly added.

Assignment 2 update (2026-11-24): The in-process seam is now `GET /habits/{habit_id}/public`. It returns only the existence flag, scheduled weekdays, check-in dates, and streak needed by insights. Insights uses HTTP with a timeout and returns a designed 404 or 503 instead of querying the habits database.

## 3. SQLite schema and data-model decision
Date: 2026-10-11
Status: Decided
Context: The habit tracker needs idempotent check-ins, seedable reference labels, and a separate insights-owned table for milestone tracking without creating a hard dependency from insights to the habits tables.
Decision: Use the schema in `schema.sql`: `habits` and `checkins` remain in the habits domain, `habit_templates` stores seed data, and `milestones` is owned by insights but intentionally has no foreign key on `habit_id`.
Alternatives considered: Adding a foreign key from `milestones.habit_id` to `habits(id)`, rejected because it couples the insights domain to this schema at the database level; storing milestones in a habits table, rejected because it violates the logical separation required by the assignment.
Consequences: The database remains simple and explainable, and it supports idempotent daily tracking (`UNIQUE(habit_id, checked_on)`) and future service splits; the cost is that the schema relies on logical references rather than a database-enforced link for insights data.

Assignment 2 update (2026-11-24): Each service now owns a SQL Server database and numbered migrations. Migration history is tracked per database, and a session-owned application lock serializes startup migration runs. Habits migration 002 backfills colors before requiring non-null values and adds a default; the service assigns a deterministic palette color from each inserted identity. Azure before/after migration evidence remains outstanding; deploying the current image applies both migrations together.

## 4. Testing strategy and scope
Date: 2026-10-11
Status: Decided
Context: The rubric emphasizes business logic tests rather than framework glue, but there are still integration checks for route behavior and idempotent boot logic. The project needs to keep coverage high without testing Flask details too heavily.
Decision: Prioritize pure-function tests for `current_scheduled_streak`, `parse_schedule`, `due_reminders`, `completion_rate`, `scheduled_day_count`, and milestone derivation, and keep a small number of route-level tests for API validation and idempotent boot behavior.
Alternatives considered: Testing only HTTP routes, rejected because it would miss core logic errors and would not provide meaningful coverage of the business rules; testing every implementation detail, rejected because it is brittle and far slower to maintain.
Consequences: The project gets reliable, readable coverage while the tests remain fast and easy to explain in class; the trade-off is that some framework plumbing is intentionally thin and not the main focus of the suite.

Assignment 2 update (2026-11-25): Pure-function tests remain, and service boundary tests now live under each service's `tests/` directory. The latest local run passed 41 tests with 89.29% total statement coverage; habits app coverage was 77%, insights app coverage 73%, and the two pure logic modules were 100%. Route/spec parity checks now include habit updates and browser-local reminder time input. Fake database tests do not replace SQL Server integration tests, which remain unverified.

## 5. Deliberately not built: server-side reminder delivery
Date: 2026-10-12
Status: Decided
Context: Users asked for reminders at a habit's scheduled time, but the assignment allows only one process and rules out background job runners, cron containers, and message brokers.
Decision: Reminders are computed by `due_reminders` and polled by the open dashboard through `/ui/reminders`; we do not build server-side delivery (email, mobile push, or alerts while the browser is closed), and we also skip accounts and per-user time zones.
Alternatives considered: An in-process scheduler thread that sends emails, rejected because it needs an external mail service and duplicates work if the app ever runs more than one instance; a cron container, rejected because a second container is out of scope.
Consequences: Reminders only fire while the dashboard tab is open, which is documented as a limitation; in Assignment 2 a separate notification service can take over delivery using the same `due_reminders` logic.

Assignment 2 update (2026-11-25): The static UI polls reminders only while visible, sends browser-local time to avoid relying on the container's clock, and reports service errors. Closed-tab notifications, authentication, and user-specific time zones remain unbuilt. The static interface now includes schedule editing, template prefill, a daily timeline, and a month calendar with completion marks.

## 6. The split and the HTTP seam
Date: 2026-11-24
Status: Decided
Context: Assignment 1 placed the habits/insights boundary behind an in-process `habits/public.py` API (ADR-2). Assignment 2 requires one process and one database per domain, with at least one user-visible cross-seam flow and designed partial failure.
Decision: Keep the same seam. The habits service exposes `GET /habits/{habit_id}/public`. Insights calls that endpoint over HTTP using `HABITS_URL` and `HABITS_TIMEOUT_S`, then computes weekly summaries and milestones. The UI also calls both services directly for its own pages. ADR-2 held; the seam did not move.
Alternatives considered: Moving weekly aggregation into the UI only, rejected because the assignment requires a server-side cross-seam call; merging databases again, rejected by §1a.
Consequences: Cross-seam integrity is enforced in code, not by foreign keys. When habits is down, insights returns a clear 503 JSON error instead of hanging or querying the habits database.

## 7. Data ownership and migrations
Date: 2026-11-24
Status: Decided
Context: Tables must belong to exactly one service, and schema changes after data exists must preserve rows. Azure evidence must show a data-preserving migration.
Decision: Habits owns `habits`, `checkins`, and `habit_templates`. Insights owns `milestones`. Each service applies numbered SQL files from its `migrations/` folder at startup, records versions in `schema_migrations`, and serializes runs with a SQL Server application lock. Habits migration `002_add_habit_color.sql` backfills colors before requiring non-null values.
Alternatives considered: Recreating databases on deploy, rejected because it destroys evidence and violates §4; a shared database with service-prefixed tables, rejected by §1a.
Consequences: Referential integrity across `milestones.habit_id` is logical only. Recovery for a bad production migration is forward-only: ship a new numbered migration, or restore the serverless database from a backup point-in-time restore and redeploy a known-good image. Staged Azure evidence still requires deploying an `001`-only image, writing data, then deploying `002`.

## 8. Serverless hosting on Azure
Date: 2026-12-06
Status: Decided
Context: §7 requires Consumption Container Apps (min 0 / max 1), one serverless SQL database per service on the free offer, one static website storage account, GHCR, and OIDC via a user-assigned identity. Azure for Students only allows a short region list; Belgium Central accepted the SQL server, while Germany West Central rejected new servers and Belgium Central rejected `--use-free-limit`.
Decision: Keep SQL Server `ndjandjgava-ieu2024-sql-belgiumcentral` in `belgiumcentral` with two plain serverless `GP_S_Gen5_1` databases (min 0.5 / max 1 vCore, 60-minute auto-pause, locally redundant backups) without the free-offer flag. Host both Container Apps in the same region, use storage account `ndjandjgavaieu2024ui` for the static UI, and authenticate GitHub Actions with managed identity `ndjandjgava-ieu2024-github` trusted only for `refs/heads/main`. Resource group remains the existing `rg-nikita`.
Alternatives considered: Recreating everything in France Central, rejected by subscription policy; waiting indefinitely for Germany West Central capacity, rejected as blocking; Azure Container Registry, rejected for fixed monthly cost when GHCR is free.
Consequences: Idle cost stays near storage-only. Cold starts must tolerate database resume (retries already in the services). Deviation from the literal free-offer wording is documented here; scale-to-zero and pay-per-use behavior still hold. At 100× traffic the first upgrades would be raising max replicas and reviewing SQL vCore/max size, not changing the split.

## 9. Pipeline and testing
Date: 2026-11-25
Status: Decided
Context: Every push/PR must be tested; only main may deploy; coverage must stay ≥70% per service; Azure must not be touched by CI unit tests.
Decision: One workflow runs pytest with coverage, Ruff, mypy, `system.yaml` schema validation, and OpenAPI validation, then builds SHA-tagged images. The deploy job runs only on `main` when `AZURE_DEPLOY_ENABLED=true`, signs in with OIDC, updates Container Apps secrets/env, publishes `ui/` to `$web`, and fails if `/health` does not return 200 in time. Cross-seam behavior is tested with a stubbed habits client for timeout/503 paths; Compose provides the real SQL path locally.
Alternatives considered: Deploying from every branch, rejected because it would mutate Azure from unfinished work; measuring coverage only on pure modules, rejected because the rubric wants service core logic covered.
Consequences: CI never opens Azure SQL. Real migration-on-Azure evidence is a manual staged deploy, not the default first image. Deliberately not tested in CI: multi-replica races, long serverless pause/resume timings, and end-to-end browser automation against Azure.

## 10. Deliberately not built: API gateway / third container
Date: 2026-12-07
Status: Decided
Context: §1c forbids a third container such as a frontend build container, gateway, or reverse proxy beyond the local nginx image used only for Compose (which does not count as a service container). CORS and two public HTTPS ingress endpoints are required instead.
Decision: Do not add Azure Front Door, Application Gateway, nginx as a cloud service, or any BFF. The browser calls both Container Apps directly; CORS is restricted to the static website origin.
Alternatives considered: A single public gateway that routes `/habits` and `/insights`, rejected as a third runtime component and unnecessary for the assignment scale.
Consequences: The UI must know both service URLs (`config.js`). Worth revisiting only if the number of browser-callable services grows, cookie-based auth appears, or a single public hostname becomes a hard product requirement.
