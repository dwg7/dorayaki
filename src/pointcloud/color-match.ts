/**
 * E033: bringing the colors of one survey project to another's, baked in when the builder scatters the points.
 *
 * Open Nagasaki publishes each survey project (a directory of its index: `sasebo-si_saza-chou`, `saikai-si`, ...) with its own color:
 * the same land looks bluer and brighter in some projects. The small trial of E033 compared four corrections at two land seams; the one
 * kept (M2) matches, per project and per height class, the mean and spread of the colors in CIELAB to those of a reference project
 * (Reinhard's color transfer, split by class): ground (less than 0.5 m above the local ground), raised (more than 2 m), and everything
 * else by the whole project. The local ground of a point is the lowest point within `GROUND_WINDOW_M` metres of its 1 m cell.
 *
 * The table (`ColorMatchTable`, JSON) holds each project's statistics and the sheet-to-project map; `npm run color:stats` writes it.
 */

export type Lab = [number, number, number];
export interface LabStats { mean: Lab; std: Lab; count: number }
export type HeightClass = "ground" | "raised" | "all";
export interface ProjectStats { ground: LabStats; raised: LabStats; all: LabStats }
export interface ColorMatchTable {
  /** The project every other one is brought to. */
  reference: string;
  projects: Record<string, ProjectStats>;
  /** Sheet code (file name without `.las`) -> project. */
  sheets: Record<string, string>;
}

/** Height above the local ground under which a point is ground, and over which it is raised (metres). */
export const GROUND_MAX_M = 0.5;
export const RAISED_MIN_M = 2;
/** The window (metres either way, in 1 m cells) in which the lowest point is the local ground. */
export const GROUND_WINDOW_M = 15;

export const heightClass = (aboveGround: number): HeightClass => (aboveGround < GROUND_MAX_M ? "ground" : aboveGround > RAISED_MIN_M ? "raised" : "all");

const WHITE = [0.95047, 1, 1.08883] as const;
const lin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c: number): number => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
const finv = (t: number): number => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));

/** sRGB (0 to 255) -> CIELAB (D65). */
export function srgbToLab(r: number, g: number, b: number): Lab {
  const R = lin(r / 255), G = lin(g / 255), B = lin(b / 255);
  const x = (0.4124 * R + 0.3576 * G + 0.1805 * B) / WHITE[0], y = (0.2126 * R + 0.7152 * G + 0.0722 * B) / WHITE[1], z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / WHITE[2];
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** CIELAB (D65) -> sRGB, each channel rounded and clamped to 0 to 255. */
export function labToSrgb(L: number, a: number, bb: number): [number, number, number] {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - bb / 200;
  const x = finv(fx) * WHITE[0], y = finv(fy) * WHITE[1], z = finv(fz) * WHITE[2];
  const R = 3.2406 * x - 1.5372 * y - 0.4986 * z, G = -0.9689 * x + 1.8758 * y + 0.0415 * z, B = 0.0557 * x - 0.204 * y + 1.057 * z;
  const c = (v: number): number => Math.round(Math.min(255, Math.max(0, gam(Math.min(1, Math.max(0, v))) * 255)));
  return [c(R), c(G), c(B)];
}

/** Sums of Lab values and squares, per class; `stats()` gives mean and standard deviation. */
export class LabAccumulator {
  private readonly s = { ground: [0, 0, 0, 0, 0, 0, 0], raised: [0, 0, 0, 0, 0, 0, 0], all: [0, 0, 0, 0, 0, 0, 0] };
  /** Adds a point to its class and to `all` (every point). */
  add(r: number, g: number, b: number, cls: HeightClass): void {
    const lab = srgbToLab(r, g, b);
    for (const k of cls === "all" ? (["all"] as const) : ([cls, "all"] as const)) {
      const a = this.s[k];
      for (let i = 0; i < 3; i++) { a[i]! += lab[i]!; a[i + 3]! += lab[i]! * lab[i]!; }
      a[6]!++;
    }
  }
  stats(): ProjectStats {
    const one = (a: number[]): LabStats => {
      const n = a[6]!;
      const mean = [0, 1, 2].map((i) => (n ? a[i]! / n : 0)) as Lab;
      const std = [0, 1, 2].map((i) => (n ? Math.sqrt(Math.max(0, a[i + 3]! / n - mean[i]! ** 2)) : 0)) as Lab;
      return { mean, std, count: n };
    };
    return { ground: one(this.s.ground), raised: one(this.s.raised), all: one(this.s.all) };
  }
}

/** Classes with fewer points than this are matched by the whole project instead. */
export const MIN_CLASS_POINTS = 1000;

/**
 * The color correction of one project: (r, g, b, height above ground) -> corrected (r, g, b), or undefined when the project is the
 * reference or not in the table (colors kept as they are).
 */
export function colorMatcher(table: ColorMatchTable, project: string | undefined): ((r: number, g: number, b: number, aboveGround: number) => [number, number, number]) | undefined {
  if (project === undefined || project === table.reference) return undefined;
  const src = table.projects[project], ref = table.projects[table.reference];
  if (!src || !ref) return undefined;
  const pick = (cls: HeightClass): [LabStats, LabStats] =>
    cls !== "all" && src[cls].count >= MIN_CLASS_POINTS && ref[cls].count >= MIN_CLASS_POINTS ? [src[cls], ref[cls]] : [src.all, ref.all];
  return (r, g, b, aboveGround) => {
    const [s, t] = pick(heightClass(aboveGround));
    const lab = srgbToLab(r, g, b);
    const out = [0, 1, 2].map((i) => ((lab[i]! - s.mean[i]!) / (s.std[i]! || 1)) * t.std[i]! + t.mean[i]!);
    return labToSrgb(out[0]!, out[1]!, out[2]!);
  };
}

/**
 * The sheet code of a LAS path (`.../01JE7723.las` -> `01JE7723`). Open Nagasaki names some projects' files differently
 * (`01ke5811_org.las` in Nagayo, Nagasaki city and Togitsu; `01JE5014_org.las` in Hirado-Matsuura; E045): a name that begins with a
 * map sheet code (two digits, two letters, four digits) gives that code in capitals; any other name, the name without `.las`.
 */
export const sheetCode = (path: string): string => {
  const name = path.replace(/^.*\//, "").replace(/\.las$/i, "");
  const m = /^(\d{2}[a-z]{2}\d{4})(?![0-9a-z])/i.exec(name);
  return m ? m[1]!.toUpperCase() : name;
};

/**
 * The project of a LAS path for the color match. A sheet split between two municipalities is listed once in Open Nagasaki's download
 * index (keyed by sheet code), so the other municipality's file of that sheet is fetched apart and unzipped as `<CODE>-<project>.las`
 * (E049, 2026-12-01): a name of that form gives that project when the table knows it; any other name, the table's sheet map.
 */
export const sheetProject = (path: string, table: Pick<ColorMatchTable, "projects" | "sheets">): string | undefined => {
  const name = path.replace(/^.*\//, "").replace(/\.las$/i, "");
  const m = /^\d{2}[a-z]{2}\d{4}-(.+)$/i.exec(name);
  if (m && table.projects[m[1]!]) return m[1]!;
  return table.sheets[sheetCode(path)];
};

/**
 * The local ground of one sheet: the lowest point per 1 m cell, then the lowest within `window` cells (a square, by two passes of a
 * running minimum). `add` every point first, then `finish`, then `above`.
 */
export class GroundGrid {
  private readonly w: number; private readonly h: number;
  private grid: Float32Array;
  constructor(private readonly minE: number, private readonly minN: number, maxE: number, maxN: number) {
    this.w = Math.max(1, Math.floor(maxE - minE) + 1); this.h = Math.max(1, Math.floor(maxN - minN) + 1);
    this.grid = new Float32Array(this.w * this.h).fill(Infinity);
  }
  private cell(e: number, n: number): number {
    const i = Math.min(this.w - 1, Math.max(0, Math.floor(e - this.minE))), j = Math.min(this.h - 1, Math.max(0, Math.floor(n - this.minN)));
    return j * this.w + i;
  }
  add(e: number, n: number, z: number): void { const k = this.cell(e, n); if (z < this.grid[k]!) this.grid[k] = z; }
  finish(window = GROUND_WINDOW_M): void {
    const { w, h } = this;
    const pass = (src: Float32Array, len: number, count: number, stride: number, step: number): Float32Array => {
      const out = new Float32Array(src.length);
      for (let line = 0; line < count; line++) {
        const base = line * stride;
        for (let i = 0; i < len; i++) {
          let m = Infinity;
          for (let k = Math.max(0, i - window); k <= Math.min(len - 1, i + window); k++) { const v = src[base + k * step]!; if (v < m) m = v; }
          out[base + i * step] = m;
        }
      }
      return out;
    };
    this.grid = pass(pass(this.grid, w, h, w, 1), h, w, 1, w);
  }
  /** Height of a point above the local ground (0 where the window held no point). */
  above(e: number, n: number, z: number): number { const g = this.grid[this.cell(e, n)]!; return Number.isFinite(g) ? z - g : 0; }
}
