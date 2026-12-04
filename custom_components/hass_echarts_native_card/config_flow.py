"""Config flow: pick the ECharts version to install."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.core import callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import SelectSelector, SelectSelectorConfig, SelectSelectorMode

from .echarts_package import EChartsPackageError, RegistryInfo
from .const import CONF_ECHARTS_VERSION, DOMAIN, LICENSE_URL, MIN_RELEASE_AGE_DAYS
from .installer import fetch_registry, get_installer

MAX_LISTED_VERSIONS = 40
PLACEHOLDERS = {"license_url": LICENSE_URL, "min_age_days": str(MIN_RELEASE_AGE_DAYS)}


def _version_schema(info: RegistryInfo, default: str) -> vol.Schema:
    versions = info.versions[:MAX_LISTED_VERSIONS]
    if default not in versions:
        versions = [default, *versions]
    options = [{"value": v, "label": f"{v} (latest)" if v == info.latest else v} for v in versions]
    return vol.Schema(
        {
            vol.Required(CONF_ECHARTS_VERSION, default=default): SelectSelector(
                SelectSelectorConfig(options=options, mode=SelectSelectorMode.DROPDOWN, custom_value=False)
            )
        }
    )


class EChartsConfigFlow(ConfigFlow, domain=DOMAIN):
    """Installs ECharts once per Home Assistant instance."""

    VERSION = 1

    def __init__(self) -> None:
        self._info: RegistryInfo | None = None

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if self._info is None:
            try:
                self._info = await fetch_registry(async_get_clientsession(self.hass))
            except EChartsPackageError:
                return self.async_abort(reason="cannot_connect")

        if user_input is not None:
            version = user_input[CONF_ECHARTS_VERSION]
            try:
                await get_installer(self.hass).async_install(version, self._info)
            except EChartsPackageError:
                errors["base"] = "download_failed"
            else:
                return self.async_create_entry(title="ECharts", data={CONF_ECHARTS_VERSION: version})

        return self.async_show_form(
            step_id="user",
            data_schema=_version_schema(self._info, self._info.latest),
            errors=errors,
            description_placeholders=PLACEHOLDERS,
        )

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return EChartsOptionsFlow()


class EChartsOptionsFlow(OptionsFlow):
    """Switch to another version, e.g. to downgrade."""

    def __init__(self) -> None:
        self._info: RegistryInfo | None = None

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        # Fetched once per flow: the versions shown in the form are the ones installed on submit, also when the
        # registry has gone away meanwhile.
        if self._info is None:
            try:
                self._info = await fetch_registry(async_get_clientsession(self.hass))
            except EChartsPackageError:
                return self.async_abort(reason="cannot_connect")
        info = self._info

        current = self.config_entry.data[CONF_ECHARTS_VERSION]
        if user_input is not None:
            version = user_input[CONF_ECHARTS_VERSION]
            try:
                await get_installer(self.hass).async_install(version, info)
            except EChartsPackageError:
                errors["base"] = "download_failed"
            else:
                # Data, not options: the update listener reloads the entry with the new version.
                self.hass.config_entries.async_update_entry(self.config_entry, data={CONF_ECHARTS_VERSION: version})
                return self.async_create_entry(data={})

        return self.async_show_form(
            step_id="init",
            data_schema=_version_schema(info, current),
            errors=errors,
            description_placeholders=PLACEHOLDERS,
        )
