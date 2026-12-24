/**
 * What an EqualTiles build may reuse from an earlier run in the same directories. A finished group of tiles is reused only if it was built
 * from the same shard files with the same recipe, and the lower orders are made only from a complete set of slice listings. No file access here.
 */
import { createHash } from "node:crypto";

/** A shard file as it lies on disk. `name` includes its tile's directory. */
export interface ShardFile { name: string; size: number; mtimeMs: number }

/** One string for a recipe and a set of shard files, whatever order they are listed in. */
export function inputSignature(recipe: Readonly<Record<string, string | number>>, files: readonly ShardFile[]): string {
  const hash = createHash("sha256").update(JSON.stringify(Object.entries(recipe).sort(([a], [b]) => (a < b ? -1 : 1))));
  for (const f of [...files].sort((a, b) => (a.name < b.name ? -1 : 1))) hash.update(`\n${f.name}\t${f.size}\t${f.mtimeMs}`);
  return hash.digest("hex");
}

/** Why these file names of a listing directory are not one complete set `slice-0-of-n.json` to `slice-(n-1)-of-n.json`, or undefined. */
export function sliceSetProblem(names: readonly string[]): string | undefined {
  const slices = names.flatMap((name) => {
    const m = /^slice-(\d+)-of-(\d+)\.json$/.exec(name);
    return m ? [{ k: Number(m[1]), n: Number(m[2]) }] : [];
  });
  if (slices.length === 0) return "no slice has finished";
  const counts = [...new Set(slices.map((s) => s.n))];
  if (counts.length > 1) return `listings of different slice counts (${counts.sort((a, b) => a - b).join(", ")}) are mixed`;
  const n = counts[0]!;
  const have = new Set(slices.map((s) => s.k));
  const missing = Array.from({ length: n }, (_, k) => k).filter((k) => !have.has(k));
  return missing.length > 0 ? `slice ${missing.join(", ")} of ${n} has not finished` : undefined;
}
