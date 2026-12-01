"""ECharts package handling without network or Home Assistant imports, so it can be tested on its own."""

from __future__ import annotations

import base64
import hashlib
import io
import os
import re
import tarfile
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from .const import ECHARTS_FILE_PREFIX, MIN_ECHARTS_VERSION, REGISTRY_HOST

# The full browser build inside the npm package: every chart type and component, defines window.echarts.
BUNDLE_CANDIDATES = ("package/dist/echarts.min.js",)
MAX_TARBALL_BYTES = 64 * 1024 * 1024
MAX_BUNDLE_BYTES = 16 * 1024 * 1024

_STABLE = re.compile(r"^\d+\.\d+\.\d+$")


class EChartsPackageError(Exception):
    """Download or verification of ECharts failed."""


@dataclass(frozen=True)
class RegistryInfo:
    """What the npm registry knows about ECharts."""

    latest: str
    versions: list[str]
    dist: dict[str, dict[str, Any]]


def parse_version(version: str) -> tuple[int, ...]:
    """Turn "6.1.0" into (6, 1, 0)."""
    return tuple(int(part) for part in version.split("."))


def parse_registry(meta: dict[str, Any]) -> RegistryInfo:
    """Extract the stable versions the card supports (newest first) and their download info."""
    versions = meta.get("versions") or {}
    minimum = parse_version(MIN_ECHARTS_VERSION)
    stable = sorted((v for v in versions if _STABLE.match(v) and parse_version(v) >= minimum), key=parse_version, reverse=True)
    if not stable:
        raise EChartsPackageError(f"the npm registry lists no ECharts version from {MIN_ECHARTS_VERSION} on")
    latest = meta.get("dist-tags", {}).get("latest")
    if latest not in stable:
        latest = stable[0]
    return RegistryInfo(latest=latest, versions=stable, dist={v: versions[v].get("dist", {}) for v in stable})


def verify_integrity(data: bytes, integrity: str) -> None:
    """Check data against an npm SRI string such as "sha512-…"."""
    for entry in integrity.split():
        algo, _, expected = entry.partition("-")
        if algo in ("sha512", "sha384", "sha256"):
            actual = base64.b64encode(hashlib.new(algo, data).digest()).decode()
            if actual == expected:
                return
            raise EChartsPackageError(f"{algo} checksum mismatch")
    raise EChartsPackageError(f"no supported checksum in {integrity!r}")


def extract_bundle(tarball: bytes) -> bytes:
    """Read the browser bundle out of the npm tarball."""
    try:
        with tarfile.open(fileobj=io.BytesIO(tarball), mode="r:gz") as tar:
            names = set(tar.getnames())
            for candidate in BUNDLE_CANDIDATES:
                if candidate not in names:
                    continue
                member = tar.getmember(candidate)
                if not member.isfile() or member.size > MAX_BUNDLE_BYTES:
                    raise EChartsPackageError(f"unexpected entry {candidate} in package")
                handle = tar.extractfile(member)
                if handle is None:
                    break
                return handle.read()
    except tarfile.TarError as err:
        raise EChartsPackageError(f"broken package: {err}") from err
    raise EChartsPackageError("package contains no browser bundle")


def bundle_name(version: str) -> str:
    """File name of a version's bundle. Each version has its own file, so a URL never changes its content and
    browsers may cache it for good. Only stable versions: the name ends up in a path and a URL."""
    if not isinstance(version, str) or not _STABLE.match(version):
        raise EChartsPackageError(f"invalid ECharts version {version!r}")
    return f"{ECHARTS_FILE_PREFIX}{version}.js"


def check_tarball_url(url: str) -> None:
    """The registry's tarball URL must point to the registry itself over https."""
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.hostname != REGISTRY_HOST:
        raise EChartsPackageError(f"unexpected download location {url!r}")


def write_bundle(directory: Path, bundle: bytes, version: str) -> None:
    """Store the bundle atomically under its version's name. Runs in the executor."""
    target = directory / bundle_name(version)
    directory.mkdir(parents=True, exist_ok=True)
    # A temp file of its own, so two writers never share one.
    fd, tmp = tempfile.mkstemp(dir=directory, prefix=f".{target.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(bundle)
        os.replace(tmp, target)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def is_installed(directory: Path, version: str) -> bool:
    """Whether `version` is stored. Runs in the executor."""
    try:
        return (directory / bundle_name(version)).is_file()
    except EChartsPackageError:
        return False


def remove_other_versions(directory: Path, keep: str) -> None:
    """Delete the bundles of other versions and leftover temp files. Runs in the executor."""
    keep_name = bundle_name(keep)
    for path in directory.glob(f"{ECHARTS_FILE_PREFIX}*.js"):
        if path.name != keep_name:
            path.unlink(missing_ok=True)
    for path in directory.glob(f".{ECHARTS_FILE_PREFIX}*.tmp"):
        path.unlink(missing_ok=True)
