# Habit Tracker

Habit Tracker is a two-service Flask application with a static browser UI.

- `services/habits` owns habits, check-ins, and habit templates.
- `services/insights` owns milestones and calls the habits service for habit data.
- `ui` is a static page served by nginx.
- SQL Server holds one database per service.

## Run locally

Copy `.env.example` to `.env`, replace placeholders, and start the stack:

    Copy-Item .env.example .env
    docker compose up --build

Open the UI at `http://localhost:8080`.
The habits API is at `http://localhost:8001` and the insights API is at `http://localhost:8002`.

SQL Server data remains in the `sqlserver-data` volume. Stop the stack with:

    docker compose down

## Environment variables

| Variable | Service | Meaning |
|---|---|---|
| `DATABASE_URL` | Both | SQL Server connection URL for the service |
| `PORT` | Both | HTTP listening port |
| `UI_ORIGIN` | Both | Allowed static UI origin |
| `HABITS_URL` | Insights | Habits service base URL |
| `HABITS_TIMEOUT_S` | Insights | Outbound timeout in seconds |
| `GIT_SHA` | Both | Version returned by `/health` |

Database passwords and Azure credentials must stay outside source control.

## Tests

The test suite covers pure schedule and insight logic plus the service boundaries:

    .\.venv\Scripts\python.exe -m pytest --cov --cov-report=term-missing --cov-fail-under=70

Lint and format checks:

    ruff check .
    ruff format --check .
    mypy

## Architecture

Insights makes one HTTP call to `GET /habits/<id>/public` before calculating weekly
data or summaries. If habits is unavailable, the insights endpoint returns a clear
503 JSON error. The UI also shows a "starting up, try again" message for cold
starts and network failures.

Each service runs migrations from its own `migrations` directory at startup.
Applied migrations are recorded in `schema_migrations`, and migrations run once
before Gunicorn starts accepting requests.

The static browser UI uses the original dashboard design with responsive
desktop and mobile layouts. It supports creating and editing a habit's
weekdays, time, and reminder; check-ins and deletion; template-based form
prefill; insights; a schedule timeline; and a month calendar that marks
completed habits.

## Azure deployment

The CLI setup, required GitHub Actions secrets, deployment gate, and post-deploy
checks are documented in [docs/AZURE_DEPLOYMENT.md](docs/AZURE_DEPLOYMENT.md).

## Live deployment

- Static UI: https://ndjandjgavaieu2024ui.z50.web.core.windows.net/
- Habits API: https://ndjandjgava-ieu2024-habits.mangohill-d265defe.belgiumcentral.azurecontainerapps.io
- Insights API: https://ndjandjgava-ieu2024-insights.mangohill-d265defe.belgiumcentral.azurecontainerapps.io

Successful CD run: https://github.com/NikitaDjandjgava/Devops_Habit_Tracker/actions/runs/47855880994

Both `/health` endpoints returned `status`/`db` ok for commit
`f4c179129c943f4d5f54605abfa0985fccb5865f` after that deployment.

The current implementation status and outstanding evidence are tracked in
[REPORT.md](REPORT.md). Design decisions are in [ADR.md](ADR.md).
