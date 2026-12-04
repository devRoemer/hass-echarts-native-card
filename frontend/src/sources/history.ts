// State history via the `history/stream` WebSocket subscription (initial data + live updates).

import { parseState } from "../pipeline/process";
import type { HomeAssistant, Sample } from "../types";

interface CompressedState {
  s: string;
  a?: Record<string, unknown>;
  lu: number;
  lc?: number;
}

interface StreamMessage {
  states: Record<string, CompressedState[]>;
  start_time?: number;
  end_time?: number;
}

export interface HistoryFeedKey {
  entityId: string;
  attribute?: string;
  start: number;
  end?: number;
}

export class HistoryFeed {
  points: Sample[] = [];
  loaded = false;
  error?: string;
  private unsub?: Promise<() => Promise<void>>;
  /** Each listener and the time before which it needs no points (see trimFor). */
  private listeners = new Map<() => void, number>();
  /** With minimal responses only the first state carries attributes. */
  private lastAttrs?: Record<string, unknown>;
  private stopped = false;

  constructor(
    private hass: HomeAssistant,
    readonly key: HistoryFeedKey,
  ) {}

  start(): void {
    this.subscribe(this.key.start);
    this.hass.connection.addEventListener?.("ready", this.onReconnect);
  }

  private subscribe(start: number): void {
    const { entityId, attribute, end } = this.key;
    const msg: Record<string, unknown> = {
      type: "history/stream",
      entity_ids: [entityId],
      start_time: new Date(start).toISOString(),
      minimal_response: attribute === undefined,
      no_attributes: attribute === undefined,
      significant_changes_only: false,
    };
    if (end !== undefined) msg.end_time = new Date(end).toISOString();
    // No automatic resubscribe: it would send this message again after every reconnect, i.e. the whole history since
    // the feed started (weeks on a wall tablet). onReconnect subscribes again from the newest point instead.
    const unsub = this.hass.connection.subscribeMessage<StreamMessage>((m) => this.onMessage(m), msg, { resubscribe: false });
    this.unsub = unsub;
    unsub.catch((e) => {
      if (this.unsub !== unsub || this.stopped) return;
      this.error = e?.message ?? String(e);
      this.loaded = true;
      this.emit();
    });
  }

  /**
   * After a reconnect: the subscription died with the old connection. Its unsubscribe must not be called (command IDs
   * start over, so it would end another subscription). The new one starts at the newest point: HA sends the state in
   * effect then (time clamped to the start), which merges with that point, and everything after it.
   */
  private onReconnect = (): void => {
    if (this.stopped) return;
    // A past range is complete once it arrived.
    if (this.key.end !== undefined && this.loaded && !this.error) return;
    this.error = undefined;
    this.subscribe(this.points[this.points.length - 1]?.[0] ?? this.key.start);
  };

  private onMessage(msg: StreamMessage): void {
    const states = msg.states?.[this.key.entityId] ?? [];
    const incoming: Sample[] = [];
    for (const st of states) {
      if (st.a) this.lastAttrs = st.a;
      const missing = ["unavailable", "unknown"].includes(st.s);
      const raw = this.key.attribute !== undefined ? (st.a ?? this.lastAttrs)?.[this.key.attribute] : st.s;
      incoming.push([Math.round(st.lu * 1000), missing ? null : parseState(raw)]);
    }
    const last = this.points[this.points.length - 1];
    if (last && incoming.length && incoming[0][0] <= last[0]) {
      // Overlap, e.g. the full history again after a WebSocket reconnect: merge by timestamp.
      const byTime = new Map(this.points.map((p) => [p[0], p] as const));
      for (const p of incoming) byTime.set(p[0], p);
      this.points = [...byTime.values()].sort((a, b) => a[0] - b[0]);
    } else {
      this.points.push(...incoming);
    }
    this.loaded = true;
    this.emit();
  }

  /** Drops points before `before`, keeping the one in effect then. */
  trim(before: number): void {
    let i = 0;
    while (i + 1 < this.points.length && this.points[i + 1][0] < before) i++;
    if (i > 0) this.points.splice(0, i);
  }

  /**
   * One listener needs no points before `before` any more. Cards with different spans can share a feed (the key is
   * only the start), so the feed only drops what no listener needs; a listener that never trimmed keeps everything.
   */
  trimFor(listener: () => void, before: number): void {
    if (!this.listeners.has(listener)) return;
    this.listeners.set(listener, before);
    this.trim(Math.min(...this.listeners.values()));
  }

  listen(fn: () => void): () => void {
    this.listeners.set(fn, -Infinity);
    return () => this.listeners.delete(fn);
  }

  get listenerCount(): number {
    return this.listeners.size;
  }

  private emit(): void {
    for (const fn of [...this.listeners.keys()]) fn();
  }

  stop(): void {
    this.stopped = true;
    this.hass.connection.removeEventListener?.("ready", this.onReconnect);
    this.unsub?.then((u) => u()).catch(() => undefined);
    this.listeners.clear();
  }
}
