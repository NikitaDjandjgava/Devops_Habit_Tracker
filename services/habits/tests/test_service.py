"""Tests for the habits HTTP service."""

import importlib

import pytest


def load_habits_app() -> object:
    """Load the habits app after test setup."""
    return importlib.import_module("services.habits.app")


def test_database_url_parses_service_connection() -> None:
    service_app = load_habits_app()
    settings = service_app.parse_database_url(
        "mssql://habits_login:local_password@sqlserver:1433/habits_db" "?login_timeout=7"
    )
    assert settings["server"] == "sqlserver"
    assert settings["port"] == 1433
    assert settings["database"] == "habits_db"
    assert settings["login_timeout"] == 7


def test_azure_database_url_uses_server_login_and_tls() -> None:
    service_app = load_habits_app()
    settings = service_app.parse_database_url(
        "mssql://habits_login:local%21secret@tracker-sql.database.windows.net"
        ":1433/habits_db?encrypt=true"
    )
    assert settings["user"] == "habits_login@tracker-sql"
    assert settings["password"] == "local!secret"  # noqa: S105
    assert settings["encryption"] == "require"


class FakeCursor:
    """Minimal SQL cursor for Flask route tests."""

    def __init__(
        self,
        fetchone_values: list[dict[str, object] | None] | None = None,
        fetchall_values: list[list[dict[str, object]]] | None = None,
        rowcount: int = 1,
    ) -> None:
        self.fetchone_values = fetchone_values or []
        self.fetchall_values = fetchall_values or []
        self.rowcount = rowcount
        self.statements: list[str] = []

    def execute(self, statement: str, _parameters: object = None) -> None:
        self.statements.append(statement)
        return None

    def fetchone(self) -> dict[str, object] | None:
        if self.fetchone_values:
            return self.fetchone_values.pop(0)
        return {"ok": 1}

    def fetchall(self) -> list[dict[str, object]]:
        if self.fetchall_values:
            return self.fetchall_values.pop(0)
        return []


class FakeDatabase:
    """Minimal SQL connection for Flask route tests."""

    def __init__(self, cursor: FakeCursor | None = None) -> None:
        self.fake_cursor = cursor or FakeCursor()
        self.committed = False
        self.rolled_back = False

    def cursor(self, as_dict: bool = False) -> FakeCursor:
        return self.fake_cursor

    def commit(self) -> None:
        self.committed = True

    def rollback(self) -> None:
        self.rolled_back = True

    def close(self) -> None:
        return None


def test_health_reports_database_state_and_cors(monkeypatch: pytest.MonkeyPatch) -> None:
    service_app = load_habits_app()
    monkeypatch.setenv("UI_ORIGIN", "https://ui.example")
    monkeypatch.setenv("GIT_SHA", "test-sha")
    monkeypatch.setattr(service_app, "connect_database", FakeDatabase)

    client = service_app.create_app().test_client()
    response = client.get("/health")

    assert response.status_code == 200
    assert response.get_json() == {
        "status": "ok",
        "db": "ok",
        "version": "test-sha",
    }
    assert response.headers["Access-Control-Allow-Origin"] == "https://ui.example"


def test_habit_list_templates_and_empty_reminders(monkeypatch: pytest.MonkeyPatch) -> None:
    service_app = load_habits_app()
    database = FakeDatabase(
        FakeCursor(
            fetchall_values=[
                [{"id": 1, "name": "Walk", "days_of_week": "0,2"}],
                [{"id": 3, "name": "Read", "cadence": "daily"}],
                [],
            ]
        )
    )
    monkeypatch.setattr(service_app, "get_database", lambda: database)
    client = service_app.create_app().test_client()

    habits = client.get("/habits")
    templates = client.get("/habits/templates")
    reminders = client.get("/habits/reminders")

    assert habits.get_json()[0]["days_of_week"] == [0, 2]
    assert templates.get_json() == [{"id": 3, "name": "Read", "cadence": "daily"}]
    assert reminders.get_json() == []


def test_create_habit_validates_and_persists_schedule(monkeypatch: pytest.MonkeyPatch) -> None:
    service_app = load_habits_app()
    database = FakeDatabase(FakeCursor(fetchone_values=[{"id": 8}]))
    monkeypatch.setattr(service_app, "get_database", lambda: database)
    client = service_app.create_app().test_client()

    invalid = client.post("/habits", json={"name": " "})
    created = client.post(
        "/habits",
        json={"name": "Walk", "days_of_week": [0, 2], "time_of_day": "07:30"},
    )

    assert invalid.status_code == 400
    assert created.status_code == 201
    assert created.get_json()["name"] == "Walk"
    assert created.get_json()["cadence"] == "weekly"
    assert created.get_json()["color"] == "blue"
    assert database.committed


def test_update_habit_persists_name_and_schedule(monkeypatch: pytest.MonkeyPatch) -> None:
    service_app = load_habits_app()
    cursor = FakeCursor(fetchone_values=[{"id": 8, "color": "teal"}])
    database = FakeDatabase(cursor)
    monkeypatch.setattr(service_app, "get_database", lambda: database)

    response = (
        service_app.create_app()
        .test_client()
        .put(
            "/habits/8",
            json={
                "name": "Evening walk",
                "days_of_week": [1, 3, 5],
                "time_of_day": "18:45",
                "alert_type": "15_before",
            },
        )
    )

    assert response.status_code == 200
    assert response.get_json() == {
        "id": 8,
        "name": "Evening walk",
        "cadence": "weekly",
        "color": "teal",
        "days_of_week": [1, 3, 5],
        "time_of_day": "18:45",
        "alert_type": "15_before",
        "alert_offset_minutes": 15,
    }
    assert "UPDATE habits" in cursor.statements[0]
    assert database.committed


def test_update_habit_rejects_invalid_data_and_missing_id(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service_app = load_habits_app()
    database = FakeDatabase(FakeCursor(fetchone_values=[None]))
    monkeypatch.setattr(service_app, "get_database", lambda: database)
    client = service_app.create_app().test_client()

    invalid = client.put("/habits/8", json={"name": " "})
    missing = client.put(
        "/habits/99",
        json={"name": "Walk", "days_of_week": [0], "time_of_day": "09:00"},
    )

    assert invalid.status_code == 400
    assert missing.status_code == 404
    assert missing.get_json() == {"error": "habit not found"}
    assert database.rolled_back
    assert not database.committed


def test_reminders_accept_browser_local_time_and_reject_invalid_values(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service_app = load_habits_app()
    database = FakeDatabase(FakeCursor(fetchall_values=[[]]))
    captured: list[object] = []
    monkeypatch.setattr(service_app, "get_database", lambda: database)
    monkeypatch.setattr(
        service_app,
        "due_reminders",
        lambda _habits, now: captured.append(now) or [],
    )
    client = service_app.create_app().test_client()

    invalid = client.get("/habits/reminders?now=2026-11-25T09:30:00")
    valid = client.get("/habits/reminders?now=2026-11-25T09:30")

    assert invalid.status_code == 400
    assert valid.status_code == 200
    assert captured == [service_app.datetime(2026, 11, 25, 9, 30)]


def test_checkin_rejects_bad_dates_then_records_valid_date(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service_app = load_habits_app()
    database = FakeDatabase(FakeCursor(fetchone_values=[{"id": 1}]))
    monkeypatch.setattr(service_app, "get_database", lambda: database)
    client = service_app.create_app().test_client()

    invalid = client.post("/habits/1/checkins", json={"date": "2026-2-3"})
    created = client.post("/habits/1/checkins", json={"date": "2026-02-03"})

    assert invalid.status_code == 400
    assert created.status_code == 201
    assert created.get_json() == {"habit_id": 1, "date": "2026-02-03"}
    assert database.committed


def test_template_creation_and_missing_template(monkeypatch: pytest.MonkeyPatch) -> None:
    service_app = load_habits_app()
    database = FakeDatabase(
        FakeCursor(
            fetchone_values=[
                None,
                {"id": 3, "name": "Read", "cadence": "daily"},
                {"id": 12},
            ]
        )
    )
    monkeypatch.setattr(service_app, "get_database", lambda: database)
    client = service_app.create_app().test_client()

    missing = client.post("/habits/from-template/99")
    created = client.post("/habits/from-template/3")

    assert missing.status_code == 404
    assert created.status_code == 201
    assert created.get_json()["id"] == 12
    assert created.get_json()["color"] == "orange"
    assert database.committed


def test_public_summary_returns_checkins_and_streak(monkeypatch: pytest.MonkeyPatch) -> None:
    service_app = load_habits_app()
    today = service_app.date.today().isoformat()
    database = FakeDatabase(
        FakeCursor(
            fetchone_values=[{"id": 1, "days_of_week": str(service_app.date.today().weekday())}],
            fetchall_values=[[{"checked_on": today}]],
        )
    )
    monkeypatch.setattr(service_app, "get_database", lambda: database)
    response = service_app.create_app().test_client().get("/habits/1/public")

    assert response.status_code == 200
    assert response.get_json()["checkin_dates"] == [today]
    assert response.get_json()["streak"] == 1


def test_delete_habit_returns_no_content_or_not_found(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    service_app = load_habits_app()
    client = service_app.create_app().test_client()

    monkeypatch.setattr(service_app, "get_database", lambda: FakeDatabase(FakeCursor(rowcount=1)))
    deleted = client.delete("/habits/1")
    monkeypatch.setattr(service_app, "get_database", lambda: FakeDatabase(FakeCursor(rowcount=0)))
    missing = client.delete("/habits/1")

    assert deleted.status_code == 204
    assert missing.status_code == 404
