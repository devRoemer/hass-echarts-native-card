// "EVAL:" strings → functions. Compiled once per config.

import { ConfigError } from "./config";
import { formatPath, isRef } from "./refs";

export const EVAL_PREFIX = "EVAL:";

/** Values the compiled code can reach besides its own arguments. */
export interface EvalScope {
  hass: unknown;
  entities: Record<string, unknown>;
  chart: unknown;
}

/**
 * Compiles an EVAL string. Errors at call time are logged and give undefined, so a faulty formatter does not break
 * the chart; with `rethrow` they reach the caller instead (map: the card shows them as a warning).
 */
export function compileEval(code: string, path: string, scope: EvalScope, { rethrow = false } = {}): (...args: unknown[]) => unknown {
  const body = code.slice(EVAL_PREFIX.length).trim();
  let factory: (s: EvalScope) => unknown;
  try {
    // The scope object is live: hass/entities/chart are updated in place by the card.
    factory = new Function("__scope", `with (__scope) { return (${body}); }`) as (s: EvalScope) => unknown;
  } catch (e) {
    throw new ConfigError(path, `EVAL syntax error: ${(e as Error).message}`);
  }
  let fn: unknown;
  try {
    fn = factory(scope);
  } catch (e) {
    throw new ConfigError(path, `EVAL error: ${(e as Error).message}`);
  }
  if (typeof fn !== "function") return () => fn;
  return (...args: unknown[]) => {
    try {
      return (fn as (...a: unknown[]) => unknown)(...args);
    } catch (e) {
      if (rethrow) throw e;
      console.error(`hass-echarts-native-card: ${path}:`, e);
      return undefined;
    }
  };
}

/**
 * `service_data` with EVAL strings: compiled once, evaluated with `hass` on every service call, e.g.
 * `start_time: "EVAL:() => new Date(Date.now() - 86400000).toISOString()"`. Errors reach the caller.
 */
export function compileServiceData(data: Record<string, unknown> | undefined, path: string, scope: EvalScope): (hass: unknown) => Record<string, unknown> {
  const compile = (value: unknown, p: string): ((hass: unknown) => unknown) => {
    if (typeof value === "string" && value.startsWith(EVAL_PREFIX)) {
      const fn = compileEval(value, p, scope, { rethrow: true });
      return (hass) => fn(hass);
    }
    if (Array.isArray(value)) {
      const parts = value.map((v, i) => compile(v, `${p}[${i}]`));
      return (hass) => parts.map((f) => f(hass));
    }
    if (value && typeof value === "object") {
      const parts = Object.entries(value).map(([k, v]) => [k, compile(v, `${p}.${k}`)] as const);
      return (hass) => Object.fromEntries(parts.map(([k, f]) => [k, f(hass)]));
    }
    return () => value;
  };
  const resolve = compile(data ?? {}, path);
  return (hass) => resolve(hass) as Record<string, unknown>;
}

/** Replaces every EVAL string in `echarts` (outside data references) with a function. */
export function compileEChartsEvals(echarts: Record<string, any>, scope: EvalScope): Record<string, any> {
  const walk = (value: unknown, path: (string | number)[]): unknown => {
    if (typeof value === "string" && value.startsWith(EVAL_PREFIX)) return compileEval(value, formatPath(path), scope);
    if (Array.isArray(value)) return value.map((v, i) => walk(v, [...path, i]));
    if (value && typeof value === "object") {
      if (isRef(value)) return value;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) out[k] = walk(v, [...path, k]);
      return out;
    }
    return value;
  };
  return walk(echarts, []) as Record<string, any>;
}
