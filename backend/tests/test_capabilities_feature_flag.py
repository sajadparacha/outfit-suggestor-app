"""Virtual Dressing Room — capability flag (Phase B).

Covers strict parsing, fail-closed defaults, auth gating and the response contract.
"""
import pytest
from fastapi import status

from config import Config
from utils.feature_flags import parse_strict_bool, read_virtual_try_on_enabled


class TestStrictBooleanParsing:
    """A typo must never enable an optional feature."""

    @pytest.mark.parametrize("value", ["true", "TRUE", " True ", "tRuE"])
    def test_only_true_is_truthy(self, value):
        assert parse_strict_bool(value) is True

    @pytest.mark.parametrize(
        "value",
        [
            "false",
            "1",
            "0",
            "yes",
            "on",
            "enabled",
            "",
            "   ",
            "truee",
            "true,false",
            None,
            1,
        ],
    )
    def test_everything_else_is_false(self, value):
        assert parse_strict_bool(value) is False

    def test_bool_passthrough(self):
        assert parse_strict_bool(True) is True
        assert parse_strict_bool(False) is False

    def test_missing_env_is_disabled(self):
        assert read_virtual_try_on_enabled({}) is False

    def test_env_only_true_enables(self):
        assert read_virtual_try_on_enabled({"VIRTUAL_TRY_ON_ENABLED": "true"}) is True
        assert read_virtual_try_on_enabled({"VIRTUAL_TRY_ON_ENABLED": "1"}) is False
        assert read_virtual_try_on_enabled({"VIRTUAL_TRY_ON_ENABLED": "garbage"}) is False


class TestCapabilitiesEndpoint:
    """/api/capabilities is authenticated and additive."""

    def test_requires_authentication(self, client):
        response = client.get("/api/capabilities")
        assert response.status_code == status.HTTP_401_UNAUTHORIZED

    def test_disabled_by_default(self, client, auth_token, monkeypatch):
        monkeypatch.setattr(Config, "VIRTUAL_TRY_ON_ENABLED", False)
        response = client.get(
            "/api/capabilities",
            headers={"Authorization": f"Bearer {auth_token}"},
        )
        assert response.status_code == status.HTTP_200_OK
        body = response.json()
        assert body == {"features": {"virtual_try_on_enabled": False}}

    def test_enabled_when_config_true(self, client, auth_token, monkeypatch):
        monkeypatch.setattr(Config, "VIRTUAL_TRY_ON_ENABLED", True)
        response = client.get(
            "/api/capabilities",
            headers={"Authorization": f"Bearer {auth_token}"},
        )
        assert response.status_code == status.HTTP_200_OK
        assert response.json()["features"]["virtual_try_on_enabled"] is True

    def test_response_is_not_intermediately_cacheable(self, client, auth_token, monkeypatch):
        monkeypatch.setattr(Config, "VIRTUAL_TRY_ON_ENABLED", True)
        response = client.get(
            "/api/capabilities",
            headers={"Authorization": f"Bearer {auth_token}"},
        )
        assert response.headers.get("cache-control") == "no-store"

    def test_no_write_or_upload_surface(self, client, auth_token):
        # The flag endpoint is read-only; it must never accept a body photo.
        response = client.post(
            "/api/capabilities",
            headers={"Authorization": f"Bearer {auth_token}"},
            json={"photo": "data:image/png;base64,AAAA"},
        )
        assert response.status_code == status.HTTP_405_METHOD_NOT_ALLOWED

    def test_invalid_token_is_rejected(self, client):
        response = client.get(
            "/api/capabilities",
            headers={"Authorization": "Bearer not-a-real-token"},
        )
        assert response.status_code == status.HTTP_401_UNAUTHORIZED
