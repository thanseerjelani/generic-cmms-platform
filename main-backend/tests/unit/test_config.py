"""Unit tests for application settings (app.core.config).

These tests verify that:
- Settings loads valid values without touching a real database.
- The required ``postgres_password`` field raises on missing values.
- ``safe_db_repr()`` never includes the password.
- The DSN properties include the correct driver prefix.
- ``get_settings()`` caching and cache_clear() work correctly.
"""

from __future__ import annotations

import pytest

from app.core.config import Settings, get_settings


def _make_settings(**overrides: str | int | bool) -> Settings:
    """Helper: construct Settings with all required fields present."""
    defaults = {
        "app_env": "local",
        "log_level": "INFO",
        "postgres_host": "db.example.com",
        "postgres_port": 5432,
        "postgres_db": "cmms_dev",
        "postgres_user": "cmms_user",
        "postgres_password": "s3cr3t!",
    }
    defaults.update(overrides)
    return Settings(**defaults)  # type: ignore[arg-type]


class TestSettingsLoading:
    def test_defaults_applied(self) -> None:
        s = _make_settings()
        assert s.app_env == "local"
        assert s.log_level == "INFO"
        assert s.db_pool_size == 10
        assert s.db_max_overflow == 20
        assert s.db_echo is False

    def test_override_values(self) -> None:
        s = _make_settings(app_env="staging", log_level="DEBUG", db_pool_size=5)
        assert s.app_env == "staging"
        assert s.log_level == "DEBUG"
        assert s.db_pool_size == 5

    def test_required_password_missing_raises(self, monkeypatch: pytest.MonkeyPatch) -> None:
        """Settings must raise when postgres_password is absent."""
        from pydantic import ValidationError

        # Remove the env var that conftest sets, so pydantic-settings cannot
        # fall back to the environment when the field is omitted.
        monkeypatch.delenv("POSTGRES_PASSWORD", raising=False)

        with pytest.raises(ValidationError):
            Settings(  # type: ignore[call-arg]
                _env_file=None,
                app_env="local",
                postgres_host="localhost",
                postgres_db="cmms",
                postgres_user="user",
                # postgres_password intentionally omitted
            )

    def test_invalid_app_env_raises(self) -> None:
        from pydantic import ValidationError

        with pytest.raises(ValidationError):
            _make_settings(app_env="development")  # only local/staging/production

    def test_pool_size_bounds(self) -> None:
        from pydantic import ValidationError

        with pytest.raises(ValidationError):
            _make_settings(db_pool_size=0)  # below minimum of 1


class TestSafeDbRepr:
    def test_safe_repr_contains_host_port_db(self) -> None:
        s = _make_settings(
            postgres_host="my-host",
            postgres_port=5433,
            postgres_db="my-db",
            postgres_password="super-secret",
        )
        safe = s.safe_db_repr()
        assert "my-host" in safe
        assert "5433" in safe
        assert "my-db" in safe

    def test_safe_repr_excludes_password(self) -> None:
        s = _make_settings(postgres_password="super-secret")
        assert "super-secret" not in s.safe_db_repr()

    def test_settings_repr_excludes_password(self) -> None:
        s = _make_settings(postgres_password="super-secret")
        assert "super-secret" not in repr(s)


class TestDsnProperties:
    def test_async_url_uses_psycopg_driver(self) -> None:
        s = _make_settings()
        assert s.async_database_url.startswith("postgresql+psycopg://")

    def test_sync_url_uses_psycopg_driver(self) -> None:
        s = _make_settings()
        assert s.sync_database_url.startswith("postgresql+psycopg://")

    def test_dsn_contains_host_db(self) -> None:
        s = _make_settings(postgres_host="pghost", postgres_db="mydb")
        assert "pghost" in s.async_database_url
        assert "mydb" in s.async_database_url

    def test_async_and_sync_urls_match(self) -> None:
        """Both URLs target the same host/db; they differ only in driver string."""
        s = _make_settings()
        # Both should reference the same host, port, db, user
        assert s.async_database_url == s.sync_database_url


class TestGetSettings:
    def test_cached_singleton(self, monkeypatch: pytest.MonkeyPatch) -> None:
        """get_settings() returns the same object on repeated calls."""
        monkeypatch.setenv("POSTGRES_PASSWORD", "cachetest")
        monkeypatch.setenv("POSTGRES_DB", "cmms_cache_test")
        get_settings.cache_clear()
        s1 = get_settings()
        s2 = get_settings()
        assert s1 is s2
        get_settings.cache_clear()

    def test_cache_clear_forces_reload(self, monkeypatch: pytest.MonkeyPatch) -> None:
        """After cache_clear(), a new environment value is picked up."""
        monkeypatch.setenv("POSTGRES_PASSWORD", "first-pass")
        monkeypatch.setenv("POSTGRES_DB", "cmms_first")
        get_settings.cache_clear()
        s1 = get_settings()

        monkeypatch.setenv("POSTGRES_PASSWORD", "second-pass")
        monkeypatch.setenv("POSTGRES_DB", "cmms_second")
        get_settings.cache_clear()
        s2 = get_settings()

        assert s1 is not s2
        assert s2.postgres_db == "cmms_second"
        get_settings.cache_clear()
