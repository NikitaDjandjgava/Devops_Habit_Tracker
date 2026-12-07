"""Verify that each OpenAPI path and method matches its Flask service."""

import importlib
import re
from pathlib import Path

import pytest
import yaml


@pytest.mark.parametrize(
    ("module_name", "spec_path"),
    [
        ("services.habits.app", "services/habits/openapi.yaml"),
        ("services.insights.app", "services/insights/openapi.yaml"),
    ],
)
def test_openapi_paths_match_registered_routes(module_name: str, spec_path: str) -> None:
    service_module = importlib.import_module(module_name)
    app = service_module.create_app()
    root = Path(__file__).parent.parent
    spec = yaml.safe_load((root / spec_path).read_text(encoding="utf-8"))
    documented = {
        path: {
            method.upper()
            for method in operations
            if method in {"get", "post", "put", "patch", "delete"}
        }
        for path, operations in spec["paths"].items()
    }

    actual: dict[str, set[str]] = {}
    for rule in app.url_map.iter_rules():
        if rule.endpoint == "static":
            continue
        path = re.sub(r"<(?:int:)?([^>]+)>", r"{\1}", rule.rule)
        methods = rule.methods & {"GET", "POST", "PUT", "PATCH", "DELETE"}
        actual.setdefault(path, set()).update(methods)

    assert documented == actual
