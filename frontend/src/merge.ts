// Deep merge with "user wins" semantics. Arrays are replaced, not merged.

const isPlain = (v: unknown): v is Record<string, any> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

export function deepMerge(base: Record<string, any>, over: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = { ...base };
  for (const [key, value] of Object.entries(over)) {
    if (value === undefined) continue;
    out[key] = isPlain(value) && isPlain(out[key]) ? deepMerge(out[key], value) : value;
  }
  return out;
}

/** Reads a nested value; missing segments return undefined. */
export function getPath(obj: unknown, path: string): unknown {
  let cur: any = obj;
  for (const key of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = cur[key];
  }
  return cur;
}

/** Sets a nested value only if nothing is set there yet. */
export function fillPath(obj: Record<string, any>, path: string, value: unknown): void {
  const keys = path.split(".");
  let cur = obj;
  for (const key of keys.slice(0, -1)) {
    if (!isPlain(cur[key])) {
      if (cur[key] !== undefined) return;
      cur[key] = {};
    }
    cur = cur[key];
  }
  const last = keys[keys.length - 1];
  if (cur[last] === undefined) cur[last] = value;
}
