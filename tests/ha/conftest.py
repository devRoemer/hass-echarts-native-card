"""Fixtures for the Home Assistant tests."""

from __future__ import annotations

from collections.abc import Generator
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from custom_components.hass_echarts_native_card.echarts_package import RegistryInfo

INFO = RegistryInfo(
    latest="6.1.0",
    versions=["6.1.0", "6.0.0", "5.6.0"],
    dist={v: {"tarball": f"https://registry.npmjs.org/echarts/-/echarts-{v}.tgz", "integrity": "sha512-x"} for v in ["6.1.0", "6.0.0", "5.6.0"]},
)


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations: None) -> None:
    """Load custom_components/ in every test."""


@pytest.fixture(autouse=True)
def own_config_dir(hass, tmp_path) -> None:
    """The installed bundle goes to a fresh folder per test, not into the shared testing_config of the plugin
    (where it stayed and made the next run skip the download)."""
    hass.config.config_dir = str(tmp_path)


@pytest.fixture
def registry() -> Generator[AsyncMock]:
    """The npm registry, as seen by the config flow and the coordinator."""
    mock = AsyncMock(return_value=INFO)
    with (
        patch("custom_components.hass_echarts_native_card.config_flow.fetch_registry", mock),
        patch("custom_components.hass_echarts_native_card.coordinator.fetch_registry", mock),
        patch("custom_components.hass_echarts_native_card.installer.fetch_registry", mock),
    ):
        yield mock


@pytest.fixture
def bundle_download() -> Generator[AsyncMock]:
    """Downloads of the ECharts bundle (no network in tests)."""
    with patch("custom_components.hass_echarts_native_card.installer.download_bundle", AsyncMock(return_value=b"/* echarts */")) as mock:
        yield mock


@pytest.fixture
def frontend(hass) -> Generator[MagicMock]:
    """http and frontend count as loaded; static paths and module URLs are recorded."""
    hass.config.components.add("http")
    hass.config.components.add("frontend")
    hass.http = MagicMock(async_register_static_paths=AsyncMock())
    js_urls: list[str] = []
    with (
        patch("custom_components.hass_echarts_native_card.add_extra_js_url", side_effect=lambda _h, url: js_urls.append(url)),
        patch("custom_components.hass_echarts_native_card.remove_extra_js_url", side_effect=lambda _h, url: js_urls.remove(url)),
    ):
        hass.http.js_urls = js_urls
        yield hass.http
