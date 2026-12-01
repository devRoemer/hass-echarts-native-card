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
  private listeners = new Set<() => void>();
  /** With minimal responses only the first state carries attributes. */
  private lastAttrs?: Record<string, unknown>;

  constructor(
    private hass: HomeAssistant,
    readonly key: HistoryFeedKey,
  ) {}

  start(): void {
    const { entityId, attribute, start, end } = this.key;
    const msg: Record<string, unknown> = {
      type: "history/stream",
      entity_ids: [entityId],
      start_time: new Date(start).toISOString(),
      minimal_response: attribute === undefined,
      no_attributes: attribute === undefined,
      significant_changes_only: false,
    };
    if (end !== undefined) msg.end_time = new Date(end).toISOString();
    this.unsub = this.hass.connection.subscribeMessage<StreamMessage>((m) => this.onMessage(m), msg);
    this.unsub.catch((e) => {
      this.error = e?.message ?? String(e);
      this.loaded = true;
      this.emit();
    });
  }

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

  /** Drops points that no listener needs any more (rolling spans), keeping one before `before`. */
  trim(before: number): void {
    let i = 0;
    while (i + 1 < this.points.length && this.points[i + 1][0] < before) i++;
    if (i > 0) this.points.splice(0, i);
  }

  listen(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  get listenerCount(): number {
    return this.listeners.size;
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  stop(): void {
    this.unsub?.then((u) => u()).catch(() => undefined);
    this.listeners.clear();
  }
}
