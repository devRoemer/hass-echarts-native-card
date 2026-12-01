"""hass-echarts-native-card: serves the card and the ECharts version the user picked."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from pathlib import Path

from homeassistant.components.frontend import add_extra_js_url, remove_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryNotReady

from .echarts_package import EChartsPackageError
from .const import ECHARTS_URL, CARD_FILE, CARD_URL, CARD_VERSION, CONF_ECHARTS_VERSION, DOMAIN
from .coordinator import RegistryCoordinator
from .installer import EChartsInstaller, get_installer

PLATFORMS = [Platform.UPDATE]
CARD_PATH = Path(__file__).parent / "frontend" / CARD_FILE


@dataclass
class RuntimeData:
    installer: EChartsInstaller
    coordinator: RegistryCoordinator
    card_url: str


type EChartsConfigEntry = ConfigEntry[RuntimeData]


def card_module_url(echarts_version: str, build: str) -> str:
    """The card's module URL. ?echarts= tells the card which bundle to load; both parameters change with
    every new card build or ECharts version, so browsers never keep an outdated copy."""
    return f"{CARD_URL}/{CARD_FILE}?v={CARD_VERSION}-{build}&echarts={echarts_version}"


def _card_build_hash() -> str:
    """Short content hash of the card file. Runs in the executor."""
    return hashlib.sha256(CARD_PATH.read_bytes()).hexdigest()[:8]


async def _async_register_static_paths(hass: HomeAssistant, installer: EChartsInstaller) -> None:
    """Static paths cannot be removed again, so they are registered once per HA run.
    Both URLs are versioned (card: version + content hash, ECharts: one file per version), so browsers may cache them
    for good."""
    if hass.data.get(DOMAIN, {}).get("static_paths"):
        return
    await installer.async_ensure_directory()
    await hass.http.async_register_static_paths(
        [
            StaticPathConfig(CARD_URL, str(Path(__file__).parent / "frontend"), cache_headers=True),
            StaticPathConfig(ECHARTS_URL, str(installer.directory), cache_headers=True),
        ]
    )
    hass.data.setdefault(DOMAIN, {})["static_paths"] = True


async def async_setup_entry(hass: HomeAssistant, entry: EChartsConfigEntry) -> bool:
    version: str = entry.data[CONF_ECHARTS_VERSION]
    installer = get_installer(hass)
    try:
        # Usually a no-op; downloads again if /config was restored without the bundle.
        await installer.async_install(version)
    except EChartsPackageError as err:
        raise ConfigEntryNotReady(f"ECharts {version} is not installed: {err}") from err

    await _async_register_static_paths(hass, installer)
    url = card_module_url(version, await hass.async_add_executor_job(_card_build_hash))
    add_extra_js_url(hass, url)
    # From here on new pages load this version. Pages opened before a version switch still load the earlier one until
    # they are reloaded, so other versions are only removed with the first setup after Home Assistant started.
    data = hass.data.setdefault(DOMAIN, {})
    if not data.get("old_versions_removed"):
        await installer.async_remove_other_versions(version)
        data["old_versions_removed"] = True

    coordinator = RegistryCoordinator(hass, entry)
    entry.runtime_data = RuntimeData(installer=installer, coordinator=coordinator, card_url=url)
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    entry.async_on_unload(entry.add_update_listener(_async_reload))
    # The registry being unreachable must not break the card, and a registry that does not answer must not hold up
    # the setup (or Home Assistant's startup) for the request timeout: the first refresh runs in the background, and
    # the update entity shows the installed version until it arrives.
    entry.async_create_background_task(hass, coordinator.async_refresh(), f"{DOMAIN} registry refresh")
    return True


async def _async_reload(hass: HomeAssistant, entry: EChartsConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: EChartsConfigEntry) -> bool:
    remove_extra_js_url(hass, entry.runtime_data.card_url)
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)


async def async_remove_entry(hass: HomeAssistant, entry: EChartsConfigEntry) -> None:
    """The integration was removed: delete the downloaded ECharts files."""
    await get_installer(hass).async_remove_all()
