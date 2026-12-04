"""Constants for hass-echarts-native-card."""

from typing import Final

DOMAIN: Final = "hass_echarts_native_card"
CARD_VERSION: Final = "1.3.0"

URL_BASE: Final = "/hass_echarts_native_card"
CARD_URL: Final = f"{URL_BASE}/card"
CARD_FILE: Final = "hass-echarts-native-card.js"
# Must match INTEGRATION_ECHARTS_DIR in frontend/src/echarts-loader.ts.
ECHARTS_URL: Final = f"{URL_BASE}/echarts"
# One file per version: echarts-6.1.0.js. Must match the URL built in frontend/src/echarts-loader.ts.
ECHARTS_FILE_PREFIX: Final = "echarts-"
STORAGE_DIR: Final = "hass_echarts_native_card"

CONF_ECHARTS_VERSION: Final = "echarts_version"
# The card uses ECharts 6 features (axisLabel.customValues, grid.outerBoundsMode, setTheme); older ones are not offered.
MIN_ECHARTS_VERSION: Final = "6.0.0"
# A release is offered this many days after it was published: a broken or compromised one is usually withdrawn by then.
MIN_RELEASE_AGE_DAYS: Final = 5

REGISTRY_HOST: Final = "registry.npmjs.org"
REGISTRY_URL: Final = f"https://{REGISTRY_HOST}/echarts"
RELEASE_URL: Final = "https://github.com/apache/echarts/releases/tag/{version}"
LICENSE_URL: Final = "https://github.com/apache/echarts/blob/master/LICENSE"
