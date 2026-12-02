// tap_action / hold_action, handled by the HA frontend through the `hass-action` event.

import type { ActionConfig } from "./config";

export function fireAction(el: HTMLElement, action: "tap" | "hold", entity: string | undefined, config: ActionConfig | undefined): void {
  const actionConfig = config ?? { action: "more-info" };
  if (actionConfig.action === "none") return;
  el.dispatchEvent(
    new CustomEvent("hass-action", {
      bubbles: true,
      composed: true,
      detail: { config: { entity, [`${action}_action`]: actionConfig }, action },
    }),
  );
}

/** Finger or pointer travel (px) beyond which a gesture is a scroll or drag, not a tap or hold. */
const MOVE_TOLERANCE = 10;

/**
 * Tells taps, holds and scrolls apart for the chart area. The chart reports a "click" on every touchend, also at the
 * end of a scroll that started on the chart, so taps are only accepted when the pointer stayed put and the
 * browser did not take the touch over for scrolling (pointercancel).
 */
export class GestureGuard {
  private timer?: number;
  private held = false;
  private moved = false;
  private tapped = false;
  private startX = 0;
  private startY = 0;
  /** The current press is a touch (its long press opens no menu). */
  private touch = false;

  constructor(
    el: HTMLElement,
    private onHold: () => void,
  ) {
    el.addEventListener("pointerdown", (e) => {
      this.touch = e.pointerType === "touch";
      // Only the main button (and touch, pen) taps and holds; holding the right button opens the browser's menu.
      if (e.button > 0) {
        this.cancel();
        return;
      }
      this.held = false;
      this.moved = false;
      this.tapped = false;
      this.startX = e.clientX;
      this.startY = e.clientY;
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => {
        if (this.moved) return;
        this.held = true;
        this.onHold();
      }, 500);
    });
    el.addEventListener("pointermove", (e) => {
      if (this.moved || e.buttons === 0) return;
      if (Math.hypot(e.clientX - this.startX, e.clientY - this.startY) > MOVE_TOLERANCE) this.cancel();
    });
    el.addEventListener("pointercancel", () => this.cancel());
    // A long press on a touch screen is the hold action, not the browser's menu (like HA's own cards).
    el.addEventListener("contextmenu", (e) => {
      if (this.touch) e.preventDefault();
    });
    for (const ev of ["pointerup", "pointerleave"]) el.addEventListener(ev, () => clearTimeout(this.timer));
  }

  private cancel(): void {
    this.moved = true;
    clearTimeout(this.timer);
  }

  /** True if the gesture that just ended was a long press (its click is not a tap). Resets the flag. */
  consumeHold(): boolean {
    const held = this.held;
    this.held = false;
    return held;
  }

  /**
   * True once per gesture if it was a plain tap: no hold, no scroll or drag. The chart may report a touch both on
   * touchend and on the emulated mouseup that follows it, so the second report of the same tap returns false.
   */
  takeTap(): boolean {
    if (this.held || this.moved || this.tapped) return false;
    this.tapped = true;
    return true;
  }
}
