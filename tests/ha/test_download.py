"""download_bundle against a response that arrives in pieces, like a real 8 MB npm tarball."""

from __future__ import annotations

import base64
import hashlib
import io
import random
import tarfile

import pytest
from homeassistant.core import HomeAssistant

from custom_components.hass_echarts_native_card import installer
from custom_components.hass_echarts_native_card.echarts_package import EChartsPackageError, RegistryInfo


def _tarball(bundle: bytes) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        info = tarfile.TarInfo("package/dist/echarts.min.js")
        info.size = len(bundle)
        tar.addfile(info, io.BytesIO(bundle))
        # Incompressible padding makes the archive span many chunks.
        noise = random.Random(0).randbytes(1_300_000)
        pad = tarfile.TarInfo("package/padding.bin")
        pad.size = len(noise)
        tar.addfile(pad, io.BytesIO(noise))
    return buf.getvalue()


class _Content:
    def __init__(self, data: bytes, piece: int) -> None:
        self._data, self._piece = data, piece

    async def read(self, n: int = -1) -> bytes:
        # Like aiohttp: only what has arrived so far, not n bytes.
        return self._data[: self._piece]

    async def iter_chunked(self, n: int):
        for i in range(0, len(self._data), min(n, self._piece)):
            yield self._data[i : i + min(n, self._piece)]


class _Response:
    def __init__(self, data: bytes, piece: int, content_length: int | None) -> None:
        self.content = _Content(data, piece)
        self.content_length = content_length

    def raise_for_status(self) -> None:
        return None

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc) -> None:
        return None


class _Session:
    def __init__(self, data: bytes, piece: int = 8192, content_length: int | None = None) -> None:
        self._args = (data, piece, content_length)

    def get(self, url: str, **kwargs) -> _Response:
        return _Response(*self._args)


def _info(data: bytes) -> RegistryInfo:
    sri = "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode()
    return RegistryInfo(latest="1.0.0", versions=["1.0.0"], dist={"1.0.0": {"tarball": "https://registry.npmjs.org/echarts/-/echarts-1.0.0.tgz", "integrity": sri}})


async def test_reads_the_whole_body_in_pieces(hass: HomeAssistant) -> None:
    data = _tarball(b"/* echarts */")
    assert len(data) > 100_000
    assert await installer.download_bundle(hass, _Session(data), _info(data), "1.0.0") == b"/* echarts */"


async def test_rejects_oversized_packages(hass: HomeAssistant, monkeypatch: pytest.MonkeyPatch) -> None:
    data = _tarball(b"x")
    monkeypatch.setattr(installer, "MAX_TARBALL_BYTES", 50_000)
    with pytest.raises(EChartsPackageError, match="too large"):
        await installer.download_bundle(hass, _Session(data), _info(data), "1.0.0")
    with pytest.raises(EChartsPackageError, match="too large"):
        await installer.download_bundle(hass, _Session(data, content_length=len(data)), _info(data), "1.0.0")


async def test_rejects_a_wrong_checksum(hass: HomeAssistant) -> None:
    data = _tarball(b"x")
    with pytest.raises(EChartsPackageError, match="checksum"):
        await installer.download_bundle(hass, _Session(data), _info(b"other"), "1.0.0")


async def test_unknown_version(hass: HomeAssistant) -> None:
    with pytest.raises(EChartsPackageError, match="not available"):
        await installer.download_bundle(hass, _Session(b""), _info(b""), "9.9.9")


async def test_rejects_a_download_from_another_host(hass: HomeAssistant) -> None:
    data = _tarball(b"x")
    info = _info(data)
    info.dist["1.0.0"]["tarball"] = "https://evil.example/echarts-1.0.0.tgz"
    with pytest.raises(EChartsPackageError, match="unexpected download location"):
        await installer.download_bundle(hass, _Session(data), info, "1.0.0")
