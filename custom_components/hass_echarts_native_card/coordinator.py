"""Polls the npm registry for new ECharts versions."""

from __future__ import annotations

import logging
from datetime import timedelta

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .echarts_package import EChartsPackageError, RegistryInfo
from .const import DOMAIN
from .installer import fetch_registry

_LOGGER = logging.getLogger(__name__)


class RegistryCoordinator(DataUpdateCoordinator[RegistryInfo]):
    """Latest ECharts release info."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        super().__init__(hass, _LOGGER, config_entry=entry, name=DOMAIN, update_interval=timedelta(hours=12))

    async def _async_update_data(self) -> RegistryInfo:
        try:
            return await fetch_registry(async_get_clientsession(self.hass))
        except EChartsPackageError as err:
            raise UpdateFailed(str(err)) from err
