/**
 * A small MapLibre control that shows what the shot player is doing (playing, finished, stopped by input) with a
 * progress bar and one button: Stop while playing, Replay afterwards (which plays the script again from its first shot).
 * While playing, the bar seeks (click or drag), a pause button holds the camera, and a menu sets the playback rate
 * (negative: backward); the rate chosen is kept for the next play.
 * The text comes from `describePlayback` (shot-player.ts); this file is only the DOM. Clicks on it are not "manual
 * input" for the player: the element carries `data-shot-control`, and `isShotControlEvent` tells the player to ignore them.
 */
import type { IControl } from "maplibre-gl";
import { describePlayback, PLAYBACK_RATES, type PlaybackState } from "./shot-player.js";

export const isShotControlEvent = (event: { target: unknown }): boolean =>
  event.target instanceof Element && event.target.closest("[data-shot-control]") !== null;

export class ShotControl implements IControl {
  private readonly root = document.createElement("div");
  private readonly text = document.createElement("div");
  /** A lamp before the text: red while the tour waits for its tiles, green while it plays (describePlayback). */
  private readonly lamp = document.createElement("span");
  private readonly label = document.createElement("span");
  private readonly bar = document.createElement("div");
  private readonly button = document.createElement("button");
  private readonly track = document.createElement("div");
  private readonly pause = document.createElement("button");
  private readonly rates = document.createElement("select");
  private readonly row = document.createElement("div");
  private readonly status = document.createElement("div");
  private playing = false;
  /** Called when the button is pressed (Stop or Replay, as shown). */
  onButton: () => void = () => {};
  /** Called with the fraction of the tour [0, 1] when the bar is clicked or dragged while playing. */
  onSeek: (fraction: number) => void = () => {};
  /** Called with the playback rate chosen (the menu, or the pause button: 0 and back). */
  onRate: (rate: number) => void = () => {};
  /** The rate the menu shows (kept across plays). */
  rate = 1;

  constructor() {
    this.root.className = "maplibregl-ctrl maplibregl-ctrl-group";
    this.root.dataset.shotControl = "1";
    Object.assign(this.root.style, { padding: "6px 8px", font: "12px/1.4 system-ui, sans-serif", width: "230px", background: "rgba(255,255,255,0.92)" });
    const track = this.track;
    Object.assign(track.style, { height: "10px", background: "var(--ui-track, #ddd)", margin: "4px 0", borderRadius: "3px", overflow: "hidden", touchAction: "none" });
    Object.assign(this.bar.style, { height: "100%", width: "0%", background: "#2a6fdb", pointerEvents: "none" });
    track.append(this.bar);
    // Seeking: a click or a drag on the bar while playing.
    const seekAt = (e: PointerEvent): void => {
      const r = track.getBoundingClientRect();
      if (r.width > 0) this.onSeek(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)));
    };
    track.addEventListener("pointerdown", (e) => {
      if (!this.playing) return;
      track.setPointerCapture(e.pointerId);
      seekAt(e);
      const move = (m: PointerEvent): void => seekAt(m);
      const up = (): void => { track.removeEventListener("pointermove", move); track.removeEventListener("pointerup", up); track.removeEventListener("pointercancel", up); };
      track.addEventListener("pointermove", move);
      track.addEventListener("pointerup", up);
      track.addEventListener("pointercancel", up);
    });
    // Pause holds the camera (rate 0); pressing it again plays at the menu's rate.
    Object.assign(this.pause.style, { width: "auto", height: "auto", padding: "2px 8px", font: "inherit", cursor: "pointer", marginLeft: "6px" });
    this.pause.type = "button";
    this.pause.textContent = "Pause";
    this.pause.addEventListener("click", () => {
      const paused = this.pause.textContent === "Resume";
      this.pause.textContent = paused ? "Pause" : "Resume";
      this.onRate(paused ? this.rate : 0);
    });
    Object.assign(this.rates.style, { font: "inherit", marginLeft: "6px" });
    this.rates.title = "Playback rate (negative: backward)";
    for (const r of PLAYBACK_RATES) {
      const o = document.createElement("option");
      o.value = String(r);
      o.textContent = r < 0 ? `◀◀ ${-r}×` : `${r}×`;
      this.rates.append(o);
    }
    this.rates.value = "1";
    this.rates.addEventListener("change", () => {
      this.rate = Number(this.rates.value);
      this.pause.textContent = "Pause";
      this.onRate(this.rate);
    });
    Object.assign(this.button.style, { width: "auto", height: "auto", padding: "2px 10px", font: "inherit", cursor: "pointer" });
    this.button.type = "button";
    this.button.addEventListener("click", () => this.onButton());
    Object.assign(this.lamp.style, { display: "inline-block", width: "9px", height: "9px", borderRadius: "50%", marginRight: "6px", verticalAlign: "baseline" });
    this.lamp.setAttribute("aria-hidden", "true");
    this.text.append(this.lamp, this.label);
    const row = this.row;
    Object.assign(row.style, { display: "flex", alignItems: "center" });
    row.append(this.button, this.pause, this.rates);
    this.status.append(this.text, track);
    this.root.append(this.status, row);
    this.show({ kind: "loading" });
  }

  /** Shows a playback state. */
  show(state: PlaybackState): void {
    const d = describePlayback(state);
    this.label.textContent = d.text;
    this.lamp.hidden = d.lamp === undefined;
    this.lamp.style.display = d.lamp === undefined ? "none" : "inline-block"; // the inline display would beat `hidden`
    // Waiting for tiles is amber, not red (hfu, 2026-11-29: work in progress, please wait; not an error), with moving stripes in the bar
    // (the keyframes `loading-stripes` are in demo/index.html, beside the tiles' own loading bar).
    const waiting = d.lamp === "amber";
    this.lamp.style.background = waiting ? "#f5a524" : "#2fa84f";
    this.lamp.style.boxShadow = waiting ? "0 0 6px #f5a524" : "none";
    this.root.title = waiting ? "Waiting for the tour's tiles before playing (E029)" : "";
    Object.assign(this.bar.style, waiting
      ? { width: "100%", background: "repeating-linear-gradient(-45deg, #f5a524 0 7px, #f9c04f 7px 14px)", backgroundSize: "20px 100%", animation: "loading-stripes 0.6s linear infinite" }
      : { width: `${Math.round(Math.min(1, Math.max(0, d.progress)) * 100)}%`, background: "#2a6fdb", animation: "none" });
    this.button.hidden = d.button === undefined;
    this.button.style.display = d.button === undefined ? "none" : "inline-block";
    if (d.button) this.button.textContent = d.button;
    const wasPlaying = this.playing;
    this.playing = state.kind === "playing";
    // MapLibre's control CSS shows every button (display: block), so `hidden` alone does not hide them.
    this.pause.style.display = this.playing ? "inline-block" : "none";
    if (this.playing && !wasPlaying) this.pause.textContent = "Pause";
    this.rates.hidden = state.kind === "loading" || state.kind === "error";
    this.track.style.cursor = this.playing ? "pointer" : "default";
    this.track.title = this.playing ? "Click or drag to move along the tour" : "";
  }

  /**
   * Layout C (layout-c.ts): the buttons and the status as two parts, to be placed apart (controls on the left, status in the bottom);
   * the control is then not added to the map.
   */
  parts(): { controls: HTMLElement; display: HTMLElement } {
    this.root.style.width = "auto";
    this.root.dataset.shotControl = "1";
    this.row.dataset.shotControl = "1";
    this.status.dataset.shotControl = "1";
    this.row.style.flexWrap = "wrap";
    this.row.style.gap = "6px";
    return { controls: this.row, display: this.status };
  }

  onAdd(): HTMLElement { return this.root; }
  onRemove(): void { this.root.remove(); }
}
