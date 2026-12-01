"""Update entity: new ECharts releases show up under Settings → Updates."""

from __future__ import annotations

from typing import Any

from homeassistant.components.update import UpdateEntity, UpdateEntityFeature
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from . import EChartsConfigEntry
from .echarts_package import EChartsPackageError
from .const import CONF_ECHARTS_VERSION, RELEASE_URL
from .coordinator import RegistryCoordinator


async def async_setup_entry(hass: HomeAssistant, entry: EChartsConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback) -> None:
    async_add_entities([EChartsUpdate(entry)])


class EChartsUpdate(CoordinatorEntity[RegistryCoordinator], UpdateEntity):
    """The installed ECharts version."""

    _attr_has_entity_name = True
    _attr_translation_key = "echarts"
    _attr_title = "ECharts"
    _attr_supported_features = UpdateEntityFeature.INSTALL | UpdateEntityFeature.SPECIFIC_VERSION

    def __init__(self, entry: EChartsConfigEntry) -> None:
        super().__init__(entry.runtime_data.coordinator)
        self._entry = entry
        self._attr_unique_id = f"{entry.entry_id}_echarts"

    @property
    def installed_version(self) -> str:
        return self._entry.data[CONF_ECHARTS_VERSION]

    @property
    def latest_version(self) -> str:
        data = self.coordinator.data
        return data.latest if data else self.installed_version

    @property
    def release_url(self) -> str:
        return RELEASE_URL.format(version=self.latest_version)

    @property
    def available(self) -> bool:
        # The installed version stays usable while the registry is unreachable.
        return True

    async def async_install(self, version: str | None, backup: bool, **kwargs: Any) -> None:
        target = version or self.latest_version
        data = self.coordinator.data
        if data and target not in data.versions:
            raise HomeAssistantError(f"ECharts {target} does not exist")
        try:
            await self._entry.runtime_data.installer.async_install(target, data)
        except EChartsPackageError as err:
            raise HomeAssistantError(str(err)) from err
        # The update listener reloads the entry, which re-registers the card with the new ?echarts= version.
        self.hass.config_entries.async_update_entry(self._entry, data={**self._entry.data, CONF_ECHARTS_VERSION: target})
