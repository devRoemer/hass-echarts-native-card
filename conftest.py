"""Loads Home Assistant's test fixtures (hass, enable_custom_integrations, …) for tests/ha.

pytest only accepts `pytest_plugins` in the top-level conftest, so it lives here and not in tests/ha.
"""

pytest_plugins = ["pytest_homeassistant_custom_component"]
