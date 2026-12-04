"""Downloads ECharts from the npm registry and keeps the bundle in /config/hass_echarts_native_card in sync with the configured version."""

from __future__ import annotations

import asyncio
import logging
import shutil
from pathlib import Path

import aiohttp

from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .echarts_package import (
    MAX_TARBALL_BYTES,
    EChartsPackageError,
    RegistryInfo,
    check_tarball_url,
    extract_bundle,
    is_installed,
    parse_registry,
    remove_other_versions,
    verify_integrity,
    write_bundle,
)
from .const import DOMAIN, REGISTRY_URL, STORAGE_DIR

TIMEOUT = aiohttp.ClientTimeout(total=120)
_LOGGER = logging.getLogger(__name__)


async def fetch_registry(session: aiohttp.ClientSession) -> RegistryInfo:
    """Load the package metadata. The full document (about 70 kB compressed), as only it has the publish times."""
    try:
        async with session.get(REGISTRY_URL, headers={"Accept": "application/json"}, timeout=TIMEOUT) as resp:
            resp.raise_for_status()
            meta = await resp.json(content_type=None)
    except (aiohttp.ClientError, TimeoutError, ValueError) as err:
        raise EChartsPackageError(f"could not reach the npm registry: {err}") from err
    return parse_registry(meta)


def verify_and_extract(tarball: bytes, integrity: str) -> bytes:
    """Checksum and unpack; CPU-bound, so it runs in the executor."""
    verify_integrity(tarball, integrity)
    return extract_bundle(tarball)


async def download_bundle(hass: HomeAssistant, session: aiohttp.ClientSession, info: RegistryInfo, version: str) -> bytes:
    """Download, verify and unpack one version."""
    dist = info.dist.get(version)
    if not dist or not dist.get("tarball") or not dist.get("integrity"):
        raise EChartsPackageError(f"ECharts {version} is not available")
    check_tarball_url(dist["tarball"])
    try:
        async with session.get(dist["tarball"], timeout=TIMEOUT) as resp:
            resp.raise_for_status()
            if (resp.content_length or 0) > MAX_TARBALL_BYTES:
                raise EChartsPackageError("package is too large")
            # content.read(n) returns whatever has arrived (up to n), so read the whole body chunk by chunk.
            chunks: list[bytes] = []
            size = 0
            async for chunk in resp.content.iter_chunked(1 << 16):
                size += len(chunk)
                if size > MAX_TARBALL_BYTES:
                    raise EChartsPackageError("package is too large")
                chunks.append(chunk)
            tarball = b"".join(chunks)
    except (aiohttp.ClientError, TimeoutError) as err:
        raise EChartsPackageError(f"download failed: {err}") from err
    return await hass.async_add_executor_job(verify_and_extract, tarball, dist["integrity"])


class EChartsInstaller:
    """Downloads ECharts versions on demand. One per Home Assistant instance (see get_installer), so its lock
    serializes installs from the config flow, the options flow and the update entity."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.directory = Path(hass.config.path(STORAGE_DIR))
        self._lock = asyncio.Lock()

    async def async_is_installed(self, version: str) -> bool:
        return await self.hass.async_add_executor_job(is_installed, self.directory, version)

    async def async_ensure_directory(self) -> None:
        await self.hass.async_add_executor_job(lambda: self.directory.mkdir(parents=True, exist_ok=True))

    async def async_install(self, version: str, info: RegistryInfo | None = None) -> None:
        """Install `version` unless it is already there."""
        async with self._lock:
            if await self.async_is_installed(version):
                return
            session = async_get_clientsession(self.hass)
            if info is None or version not in info.dist:
                info = await fetch_registry(session)
            try:
                bundle = await download_bundle(self.hass, session, info, version)
            except EChartsPackageError as err:
                _LOGGER.warning("Installing ECharts %s failed: %s", version, err)
                raise
            await self.hass.async_add_executor_job(write_bundle, self.directory, bundle, version)
            _LOGGER.info("Installed ECharts %s", version)

    async def async_remove_other_versions(self, keep: str) -> None:
        """Drop the bundles no card URL points to any more (called once `keep` is the one in use)."""
        async with self._lock:
            await self.hass.async_add_executor_job(remove_other_versions, self.directory, keep)

    async def async_remove_all(self) -> None:
        """Delete the storage folder (the integration was removed)."""
        async with self._lock:
            await self.hass.async_add_executor_job(lambda: shutil.rmtree(self.directory, ignore_errors=True))


def get_installer(hass: HomeAssistant) -> EChartsInstaller:
    """The installer of this Home Assistant instance."""
    data = hass.data.setdefault(DOMAIN, {})
    if "installer" not in data:
        data["installer"] = EChartsInstaller(hass)
    return data["installer"]
