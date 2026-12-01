"""Tests for echarts_package (stdlib only: python -m unittest discover tests)."""

from __future__ import annotations

import base64
import hashlib
import importlib
import io
import sys
import tarfile
import tempfile
import types
import unittest
from pathlib import Path

# Import the module without running the integration's __init__ (which needs Home Assistant).
PKG_DIR = Path(__file__).resolve().parents[1] / "custom_components" / "hass_echarts_native_card"
pkg = types.ModuleType("hana")
pkg.__path__ = [str(PKG_DIR)]
sys.modules.setdefault("hana", pkg)
echarts_package = importlib.import_module("hana.echarts_package")


def make_tarball(files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for name, data in files.items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
    return buf.getvalue()


def sri(data: bytes) -> str:
    return "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode()


class ParseRegistryTest(unittest.TestCase):
    def test_sorts_stable_versions_newest_first(self) -> None:
        meta = {
            "dist-tags": {"latest": "6.1.0"},
            "versions": {v: {"dist": {"tarball": v}} for v in ["4.7.0", "8.10.0-rc.1", "6.1.0", "8.10.0", "10.0.0"]},
        }
        info = echarts_package.parse_registry(meta)
        self.assertEqual(info.versions, ["10.0.0", "8.10.0", "6.1.0"])
        self.assertEqual(info.latest, "6.1.0")

    def test_leaves_out_versions_before_6(self) -> None:
        """The card needs ECharts 6; older versions are neither offered nor installable via the update entity."""
        meta = {"dist-tags": {"latest": "6.1.0"}, "versions": {v: {"dist": {}} for v in ["3.8.5", "4.9.0", "5.6.0", "6.0.0", "6.1.0"]}}
        info = echarts_package.parse_registry(meta)
        self.assertEqual(info.versions, ["6.1.0", "6.0.0"])
        self.assertEqual(set(info.dist), {"6.1.0", "6.0.0"})

    def test_only_old_versions(self) -> None:
        with self.assertRaises(echarts_package.EChartsPackageError):
            echarts_package.parse_registry({"versions": {"5.6.0": {}}})

    def test_latest_falls_back_to_newest_stable(self) -> None:
        meta = {"dist-tags": {"latest": "9.0.0-beta"}, "versions": {"6.0.0": {}, "9.0.0-beta": {}}}
        self.assertEqual(echarts_package.parse_registry(meta).latest, "6.0.0")

    def test_no_versions(self) -> None:
        with self.assertRaises(echarts_package.EChartsPackageError):
            echarts_package.parse_registry({"versions": {}})


class IntegrityTest(unittest.TestCase):
    def test_accepts_matching_checksum(self) -> None:
        echarts_package.verify_integrity(b"abc", sri(b"abc"))

    def test_rejects_mismatch(self) -> None:
        with self.assertRaises(echarts_package.EChartsPackageError):
            echarts_package.verify_integrity(b"abc", sri(b"abd"))

    def test_rejects_unknown_algorithm(self) -> None:
        with self.assertRaises(echarts_package.EChartsPackageError):
            echarts_package.verify_integrity(b"abc", "md5-xyz")


class ExtractTest(unittest.TestCase):
    def test_takes_the_full_browser_build(self) -> None:
        tgz = make_tarball({"package/dist/echarts.min.js": b"min", "package/dist/echarts.simple.min.js": b"simple"})
        self.assertEqual(echarts_package.extract_bundle(tgz), b"min")

    def test_missing_bundle(self) -> None:
        with self.assertRaises(echarts_package.EChartsPackageError):
            echarts_package.extract_bundle(make_tarball({"package/README.md": b"x"}))

    def test_broken_tarball(self) -> None:
        with self.assertRaises(echarts_package.EChartsPackageError):
            echarts_package.extract_bundle(b"not a tarball")


class StorageTest(unittest.TestCase):
    def test_one_file_per_version(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp) / "store"
            self.assertFalse(echarts_package.is_installed(directory, "6.1.0"))
            echarts_package.write_bundle(directory, b"js", "6.1.0")
            echarts_package.write_bundle(directory, b"old", "6.0.0")
            self.assertEqual((directory / "echarts-6.1.0.js").read_bytes(), b"js")
            self.assertTrue(echarts_package.is_installed(directory, "6.1.0"))
            self.assertTrue(echarts_package.is_installed(directory, "6.0.0"))
            # Written through a temp file of its own, which does not stay behind.
            self.assertEqual(sorted(p.name for p in directory.iterdir()), ["echarts-6.0.0.js", "echarts-6.1.0.js"])

    def test_version_names_are_checked(self) -> None:
        for bad in ["../../evil", "6.1", "6.1.0-rc.2", "", None]:
            with self.assertRaises(echarts_package.EChartsPackageError):
                echarts_package.bundle_name(bad)  # type: ignore[arg-type]
        with tempfile.TemporaryDirectory() as tmp:
            self.assertFalse(echarts_package.is_installed(Path(tmp), "../x"))

    def test_remove_other_versions(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            for v in ["6.0.0", "6.1.0", "5.6.0"]:
                echarts_package.write_bundle(directory, b"js", v)
            (directory / ".echarts-6.1.1.js.abc.tmp").write_bytes(b"half")
            (directory / "notes.txt").write_text("mine")
            echarts_package.remove_other_versions(directory, "6.1.0")
            self.assertEqual(sorted(p.name for p in directory.iterdir()), ["echarts-6.1.0.js", "notes.txt"])


class TarballUrlTest(unittest.TestCase):
    def test_accepts_the_registry(self) -> None:
        echarts_package.check_tarball_url("https://registry.npmjs.org/echarts/-/echarts-6.1.0.tgz")

    def test_rejects_other_hosts_and_plain_http(self) -> None:
        for url in [
            "https://evil.example/echarts-6.1.0.tgz",
            "http://registry.npmjs.org/echarts/-/echarts-6.1.0.tgz",
            "https://registry.npmjs.org.evil.example/a.tgz",
            "file:///etc/passwd",
        ]:
            with self.assertRaises(echarts_package.EChartsPackageError, msg=url):
                echarts_package.check_tarball_url(url)


if __name__ == "__main__":
    unittest.main()
