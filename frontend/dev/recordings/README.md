# Recordings

Real data from a Home Assistant instance, replayed by the mock (`?recording=<name>`). Files here are personal data
and are **not committed** (see `.gitignore`); only this README is.

Record in the browser console of a logged-in HA page (read-only WebSocket calls):

```js
const hass = document.querySelector("home-assistant").hass;
const ids = ["sensor.a", "sensor.b"];
const now = Date.now();
const msg = await new Promise(async (resolve) => {
  const unsub = await hass.connection.subscribeMessage((m) => { resolve(m); unsub(); }, {
    type: "history/stream", entity_ids: ids, start_time: new Date(now - 864e5).toISOString(),
    minimal_response: true, no_attributes: true, significant_changes_only: false,
  });
});
const states = Object.fromEntries(ids.map((id) => [id, {
  state: hass.states[id].state,
  attributes: hass.states[id].attributes,
  precision: hass.entities[id]?.display_precision,
}]));
copy(JSON.stringify({ recorded_at: now, states, history: { states: Object.fromEntries(
  Object.entries(msg.states).map(([k, v]) => [k, v.map((x) => [x.s, Math.round(x.lu * 1000)])])) } }));
```

Paste into `dev/recordings/<name>.json`.
