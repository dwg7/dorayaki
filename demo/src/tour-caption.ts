/**
 * The line of text a tour shows while a shot plays (a beat's `caption` in the director plan, the shot's `caption` in the script;
 * michiyuki hands the shot to `onShot` and draws nothing itself). One element over the map, in the lower third, that fades
 * between lines; a shot without a caption clears it. It does not take clicks, so the map stays as it was.
 */
export interface TourCaption {
  /** Show this line (undefined or empty: none). */
  set(text: string | undefined): void;
}

const ID = "tour-caption";

export function tourCaption(parent: HTMLElement): TourCaption {
  let el = parent.querySelector<HTMLElement>(`#${ID}`);
  if (!el) {
    el = Object.assign(document.createElement("div"), { id: ID });
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    Object.assign(el.style, {
      position: "absolute", left: "50%", bottom: "26%", transform: "translateX(-50%)", maxWidth: "70%", padding: "8px 20px",
      borderRadius: "6px", background: "rgba(10, 14, 12, 0.55)", color: "#fff", font: "500 20px/1.35 system-ui, sans-serif",
      textAlign: "center", letterSpacing: "0.02em", textShadow: "0 1px 3px rgba(0, 0, 0, 0.6)", pointerEvents: "none", opacity: "0",
      transition: "opacity 0.5s ease", zIndex: "5", backdropFilter: "blur(6px)",
    } satisfies Partial<CSSStyleDeclaration>);
    parent.appendChild(el);
  }
  const node = el;
  let shown = "";
  let pending: ReturnType<typeof setTimeout> | undefined;
  return {
    set(text) {
      const next = text ?? "";
      if (next === shown) return;
      shown = next;
      if (pending) clearTimeout(pending);
      // Fade the old line out, then the new one in (a line to a line: 0.5 s each).
      node.style.opacity = "0";
      pending = setTimeout(() => {
        node.textContent = next;
        node.style.opacity = next ? "1" : "0";
      }, node.textContent ? 500 : 0);
    },
  };
}
