"""Tests for the insights HTTP service."""

import importlib
import json

import pytest


def load_insights_app() -> object:
    """Load the insights app after test setup."""
    return importlib.import_module("services.insights.app")


def test_habits_call_returns_designed_timeout_error(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service_app = load_insights_app()
    monkeypatch.setenv("HABITS_URL", "http://habits:8000")
    monkeypatch.setenv("HABITS_TIMEOUT_S", "1")

    def timeout_error(*_args: object, **_kwargs: object) -> None:
        raise TimeoutError()

    monkeypatch.setattr(service_app, "urlopen", timeout_error)
    result, status = service_app.call_habits(42)

    assert result is None
    assert status == 503


def test_habits_call_returns_not_found(monkeypatch: pytest.MonkeyPatch) -> None:
    service_app = load_insights_app()
    monkeypatch.setenv("HABITS_URL", "http://habits:8000")

    def not_found(*_args: object, **_kwargs: object) -> None:
        raise service_app.HTTPError(
            "http://habits:8000",
            404,
            "not found",
            {},
            None,
        )

    monkeypatch.setattr(service_app, "urlopen", not_found)
    result, status = service_app.call_habits(99)

    assert result is None
    assert status == 404


def test_habits_call_rejects_non_http_scheme(monkeypatch: pytest.MonkeyPatch) -> None:
    service_app = load_insights_app()
    monkeypatch.setenv("HABITS_URL", "ftp://habits.example")

    result, status = service_app.call_habits(42)

    assert result is None
    assert status == 503


class FakeResponse:
    """HTTP response double for the habits-service boundary."""

    status = 200

    def __init__(self, body: bytes) -> None:
        self.body = body
        self.status = 200

    def __enter__(self) -> "FakeResponse":
        return self

    def __exit__(self, *_args: object) -> None:
        return None

    def read(self) -> bytes:
        return self.body


def test_habits_call_rejects_malformed_success_response(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service_app = load_insights_app()
    monkeypatch.setenv("HABITS_URL", "http://habits:8000")
    monkeypatch.setattr(
        service_app,
        "urlopen",
        lambda *_args, **_kwargs: FakeResponse(b"not-json"),
    )

    result, status = service_app.call_habits(42)

    assert result is None
    assert status == 503


def test_habits_call_accepts_valid_public_response(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service_app = load_insights_app()
    monkeypatch.setenv("HABITS_URL", "http://habits:8000")
    payload = {
        "habit_id": 42,
        "exists": True,
        "scheduled_weekdays": [0, 2, 4],
        "checkin_dates": ["2025-01-03"],
        "streak": 1,
    }
    monkeypatch.setattr(
        service_app,
        "urlopen",
        lambda *_args, **_kwargs: FakeResponse(json.dumps(payload).encode()),
    )

    result, status = service_app.call_habits(42)

    assert result == payload
    assert status == 200


def test_habits_call_propagates_upstream_error_status(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service_app = load_insights_app()
    monkeypatch.setenv("HABITS_URL", "http://habits:8000")
    response = FakeResponse(b"")
    response.status = 502
    monkeypatch.setattr(service_app, "urlopen", lambda *_args, **_kwargs: response)

    result, status = service_app.call_habits(42)

    assert result is None
    assert status == 502


class FakeCursor:
    """Cursor double for the insights database boundary."""

    def __init__(self, fetchall_values: list[list[dict[str, object]]] | None = None) -> None:
        self.fetchall_values = fetchall_values or []

    def execute(self, _statement: str, _parameters: object = None) -> None:
        return None

    def fetchone(self) -> dict[str, int]:
        return {"ok": 1}

    def fetchall(self) -> list[dict[str, object]]:
        if self.fetchall_values:
            return self.fetchall_values.pop(0)
        return []


class FakeDatabase:
    """Connection double for insights route tests."""

    def __init__(self, cursor: FakeCursor | None = None) -> None:
        self.fake_cursor = cursor or FakeCursor()
        self.committed = False

    def cursor(self, as_dict: bool = False) -> FakeCursor:
        return self.fake_cursor

    def commit(self) -> None:
        self.committed = True

    def rollback(self) -> None:
        return None

    def close(self) -> None:
        return None


def test_health_route_checks_database_and_reports_version(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service_app = load_insights_app()
    monkeypatch.setenv("GIT_SHA", "test-sha")
    monkeypatch.setattr(service_app, "get_database", lambda: FakeDatabase())

    response = service_app.create_app().test_client().get("/health")

    assert response.status_code == 200
    assert response.get_json()["version"] == "test-sha"


def test_weekly_summary_and_milestones_routes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service_app = load_insights_app()
    today = service_app.date.today().isoformat()
    payload = {
        "habit_id": 42,
        "exists": True,
        "scheduled_weekdays": [service_app.date.today().weekday()],
        "checkin_dates": [today],
        "streak": 31,
    }
    database = FakeDatabase(FakeCursor(fetchall_values=[[{"id": 1, "kind": "streak_7"}]]))
    monkeypatch.setattr(service_app, "call_habits", lambda _habit_id: (payload, 200))
    monkeypatch.setattr(service_app, "get_database", lambda: database)
    client = service_app.create_app().test_client()

    weekly = client.get("/insights/42/weekly")
    summary = client.get("/insights/42/summary")
    milestones = client.get("/insights/42/milestones")

    assert weekly.status_code == 200
    assert weekly.get_json()["rate"] == 1.0
    assert summary.status_code == 200
    assert summary.get_json()["streak"] == 31
    assert milestones.status_code == 200
    assert database.committed


def test_insights_routes_report_habits_service_errors(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service_app = load_insights_app()
    monkeypatch.setattr(service_app, "call_habits", lambda _habit_id: (None, 503))
    client = service_app.create_app().test_client()

    for path in (
        "/insights/42/weekly",
        "/insights/42/summary",
        "/insights/42/milestones",
    ):
        response = client.get(path)
        assert response.status_code == 503
        assert response.get_json() == {"error": "habits service unavailable"}


def test_insights_database_uses_azure_login_and_encryption(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service_app = load_insights_app()
    monkeypatch.setenv(
        "DATABASE_URL",
        "mssql://insights_login:local%21secret@tracker-sql.database.windows.net"
        ":1433/insights_db?encrypt=true",
    )
    captured: dict[str, object] = {}

    def fake_connect(**settings: object) -> FakeDatabase:
        captured.update(settings)
        return FakeDatabase()

    monkeypatch.setattr(service_app.pymssql, "connect", fake_connect)

    service_app.connect_database()

    assert captured["user"] == "insights_login@tracker-sql"
    assert captured["password"] == "local!secret"  # noqa: S105
    assert captured["encryption"] == "require"


def test_database_connection_is_cached_for_one_app_context(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service_app = load_insights_app()
    database = FakeDatabase()
    monkeypatch.setattr(service_app, "connect_database", lambda: database)
    app = service_app.create_app()

    with app.app_context():
        assert service_app.get_database() is database
        assert service_app.get_database() is database
