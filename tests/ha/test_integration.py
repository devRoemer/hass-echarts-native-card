"""Config flow, setup, update entity and options flow against Home Assistant."""

from __future__ import annotations

import asyncio
import re
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from homeassistant import config_entries
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.exceptions import HomeAssistantError
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.hass_echarts_native_card.echarts_package import EChartsPackageError
from custom_components.hass_echarts_native_card.const import CARD_VERSION, CONF_ECHARTS_VERSION, DOMAIN, LICENSE_URL, MIN_RELEASE_AGE_DAYS

DOMAIN_PATH = "custom_components.hass_echarts_native_card"


def assert_card_urls(urls: list[str], echarts: str) -> None:
    """One module URL with the card version, a content hash of the build and the ECharts version."""
    pattern = rf"^/hass_echarts_native_card/card/hass-echarts-native-card\.js\?v={re.escape(CARD_VERSION)}-[0-9a-f]{{8}}&echarts={re.escape(echarts)}$"
    assert len(urls) == 1 and re.match(pattern, urls[0]), urls



async def _stored(hass: HomeAssistant) -> dict[str, bytes]:
    """The files in the storage folder, by name."""
    folder = Path(hass.config.path("hass_echarts_native_card"))

    def read() -> dict[str, bytes]:
        return {p.name: p.read_bytes() for p in folder.iterdir()} if folder.is_dir() else {}

    return await hass.async_add_executor_job(read)

async def test_flow_installs_the_chosen_version(hass: HomeAssistant, registry, bundle_download, frontend) -> None:
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    assert result["type"] is FlowResultType.FORM
    assert result["description_placeholders"] == {"license_url": LICENSE_URL, "min_age_days": str(MIN_RELEASE_AGE_DAYS)}
    schema = result["data_schema"].schema
    key = next(iter(schema))
    assert key.default() == "6.1.0"

    result = await hass.config_entries.flow.async_configure(result["flow_id"], {CONF_ECHARTS_VERSION: "6.0.0"})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["data"] == {CONF_ECHARTS_VERSION: "6.0.0"}
    await hass.async_block_till_done()

    assert await _stored(hass) == {"echarts-6.0.0.js": b"/* echarts */"}
    assert_card_urls(frontend.js_urls, "6.0.0")


async def test_flow_aborts_without_registry(hass: HomeAssistant, registry) -> None:
    registry.side_effect = EChartsPackageError("offline")
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    assert result["type"] is FlowResultType.ABORT
    assert result["reason"] == "cannot_connect"


async def test_flow_shows_download_errors(hass: HomeAssistant, registry, bundle_download) -> None:
    bundle_download.side_effect = EChartsPackageError("sha512 checksum mismatch")
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {CONF_ECHARTS_VERSION: "6.1.0"})
    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == {"base": "download_failed"}


async def test_single_instance(hass: HomeAssistant, registry) -> None:
    MockConfigEntry(domain=DOMAIN, data={CONF_ECHARTS_VERSION: "6.1.0"}).add_to_hass(hass)
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    assert result["type"] is FlowResultType.ABORT
    assert result["reason"] == "single_instance_allowed"


async def _setup(hass: HomeAssistant, version: str = "6.0.0") -> MockConfigEntry:
    entry = MockConfigEntry(domain=DOMAIN, data={CONF_ECHARTS_VERSION: version})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    # The registry refresh runs in the background.
    await hass.async_block_till_done(wait_background_tasks=True)
    return entry


async def test_setup_serves_card_and_echarts(hass: HomeAssistant, registry, bundle_download, frontend) -> None:
    await _setup(hass)
    paths = frontend.async_register_static_paths.call_args.args[0]
    assert [p.url_path for p in paths] == ["/hass_echarts_native_card/card", "/hass_echarts_native_card/echarts"]
    assert paths[0].path.endswith("custom_components/hass_echarts_native_card/frontend")
    assert paths[1].path == hass.config.path("hass_echarts_native_card")
    # Versioned URLs, so long-lived browser caching is safe and keeps dashboards fast.
    assert all(p.cache_headers for p in paths)
    # The bundle was missing, so setup downloaded it.
    bundle_download.assert_awaited_once()


async def test_setup_retries_when_bundle_cannot_be_installed(hass: HomeAssistant, registry, bundle_download, frontend) -> None:
    bundle_download.side_effect = EChartsPackageError("offline")
    entry = MockConfigEntry(domain=DOMAIN, data={CONF_ECHARTS_VERSION: "6.0.0"})
    entry.add_to_hass(hass)
    await hass.config_entries.async_setup(entry.entry_id)
    assert entry.state is config_entries.ConfigEntryState.SETUP_RETRY


async def test_setup_works_while_registry_is_offline(hass: HomeAssistant, registry, bundle_download, frontend) -> None:
    await _setup(hass)
    await hass.config_entries.async_unload(hass.config_entries.async_entries(DOMAIN)[0].entry_id)
    registry.side_effect = EChartsPackageError("offline")
    entry = hass.config_entries.async_entries(DOMAIN)[0]
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    state = hass.states.get("update.echarts")
    assert state.state == "off"
    assert state.attributes["installed_version"] == "6.0.0"


async def test_setup_does_not_wait_for_a_slow_registry(hass: HomeAssistant, registry, bundle_download, frontend) -> None:
    """A registry that does not answer must not hold up the setup (and HA's startup) for the request timeout."""
    entry = await _setup(hass)
    assert await hass.config_entries.async_unload(entry.entry_id)
    info = registry.return_value
    answer = asyncio.Event()

    async def slow_registry(*_args: object) -> object:
        await answer.wait()
        return info

    registry.side_effect = slow_registry
    async with asyncio.timeout(5):
        assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    # Until the registry answers, the update entity shows the installed version as the latest.
    state = hass.states.get("update.echarts")
    assert state.state == "off"
    assert state.attributes["latest_version"] == "6.0.0"

    answer.set()
    await hass.async_block_till_done(wait_background_tasks=True)
    state = hass.states.get("update.echarts")
    assert state.state == "on"
    assert state.attributes["latest_version"] == "6.1.0"


async def test_update_entity_and_install(hass: HomeAssistant, registry, bundle_download, frontend) -> None:
    entry = await _setup(hass)
    state = hass.states.get("update.echarts")
    assert state.state == "on"
    assert state.attributes["installed_version"] == "6.0.0"
    assert state.attributes["latest_version"] == "6.1.0"
    assert state.attributes["release_url"] == "https://github.com/apache/echarts/releases/tag/6.1.0"

    await hass.services.async_call("update", "install", {"entity_id": "update.echarts"}, blocking=True)
    await hass.async_block_till_done(wait_background_tasks=True)
    assert entry.data == {CONF_ECHARTS_VERSION: "6.1.0"}
    assert_card_urls(frontend.js_urls, "6.1.0")
    assert hass.states.get("update.echarts").state == "off"


async def test_install_specific_version(hass: HomeAssistant, registry, bundle_download, frontend) -> None:
    entry = await _setup(hass, "6.1.0")
    await hass.services.async_call("update", "install", {"entity_id": "update.echarts", "version": "6.0.0"}, blocking=True)
    await hass.async_block_till_done()
    assert entry.data == {CONF_ECHARTS_VERSION: "6.0.0"}


async def test_versions_before_6_cannot_be_installed(hass: HomeAssistant, registry, bundle_download, frontend) -> None:
    """The registry info only lists versions the card supports, so the update entity refuses older ones."""
    entry = await _setup(hass, "6.1.0")
    with pytest.raises(HomeAssistantError):
        await hass.services.async_call("update", "install", {"entity_id": "update.echarts", "version": "5.6.0"}, blocking=True)
    assert entry.data == {CONF_ECHARTS_VERSION: "6.1.0"}


async def test_options_flow_switches_version(hass: HomeAssistant, registry, bundle_download, frontend) -> None:
    entry = await _setup(hass, "6.1.0")
    result = await hass.config_entries.options.async_init(entry.entry_id)
    assert result["type"] is FlowResultType.FORM
    assert result["description_placeholders"] == {"license_url": LICENSE_URL, "min_age_days": str(MIN_RELEASE_AGE_DAYS)}
    result = await hass.config_entries.options.async_configure(result["flow_id"], {CONF_ECHARTS_VERSION: "6.0.0"})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    assert entry.data == {CONF_ECHARTS_VERSION: "6.0.0"}
    assert_card_urls(frontend.js_urls, "6.0.0")
    # Each version has its own file. Pages opened before the switch may still load 6.1.0 until they are reloaded.
    assert sorted(await _stored(hass)) == ["echarts-6.0.0.js", "echarts-6.1.0.js"]


async def test_options_flow_keeps_the_versions_it_showed(hass: HomeAssistant, registry, bundle_download, frontend) -> None:
    """The registry going away between showing the form and submitting it does not lose the choice."""
    entry = await _setup(hass, "6.1.0")
    result = await hass.config_entries.options.async_init(entry.entry_id)
    # Fetching the registry again on submit would abort the flow with cannot_connect.
    registry.side_effect = EChartsPackageError("offline")
    result = await hass.config_entries.options.async_configure(result["flow_id"], {CONF_ECHARTS_VERSION: "6.0.0"})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    assert entry.data == {CONF_ECHARTS_VERSION: "6.0.0"}


async def test_setup_after_start_removes_other_versions(hass: HomeAssistant, registry, bundle_download, frontend) -> None:
    """Files of versions switched away from in an earlier run of Home Assistant go with the first setup."""
    folder = Path(hass.config.path("hass_echarts_native_card"))

    def write_old() -> None:
        folder.mkdir(parents=True)
        (folder / "echarts-6.1.0.js").write_bytes(b"/* old */")
        (folder / ".echarts-6.1.0.js.abc.tmp").write_bytes(b"")

    await hass.async_add_executor_job(write_old)
    await _setup(hass, "6.0.0")
    assert list(await _stored(hass)) == ["echarts-6.0.0.js"]


async def test_unload_removes_the_card(hass: HomeAssistant, registry, bundle_download, frontend) -> None:
    entry = await _setup(hass)
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert frontend.js_urls == []


async def test_removing_the_integration_deletes_the_files(hass: HomeAssistant, registry, bundle_download, frontend) -> None:
    entry = await _setup(hass)
    assert await _stored(hass)
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert await _stored(hass) == {}


async def test_one_installer_for_flows_and_entry(hass: HomeAssistant, registry, bundle_download, frontend) -> None:
    """Config flow, options flow and update entity share one installer, so its lock serializes their installs."""
    from custom_components.hass_echarts_native_card.installer import get_installer

    entry = await _setup(hass)
    assert entry.runtime_data.installer is get_installer(hass)
