/**
 * E055: what is kept after it leaves the drawn set, least recently left first out, bounded by a byte budget and by a count. The
 * layer keeps tiles' GPU buffers in it, so a tile that comes back is drawn again without an upload. No DOM or WebGL here: the
 * caller frees what `put` and `drain` give back.
 */
export class Retained<T> {
  private readonly entries = new Map<string, { value: T; bytes: number }>(); // insertion order = age
  private total = 0;

  constructor(readonly maxBytes: number, readonly maxCount: number) {}

  get bytes(): number {
    return this.total;
  }

  get count(): number {
    return this.entries.size;
  }

  get(key: string): T | undefined {
    return this.entries.get(key)?.value;
  }

  /** Remove and return an entry (it is in use again). */
  take(key: string): T | undefined {
    const e = this.entries.get(key);
    if (!e) return undefined;
    this.entries.delete(key);
    this.total -= e.bytes;
    return e.value;
  }

  /**
   * Keep a value as the newest. Returns what no longer fits, oldest first; a value larger than the whole budget is returned at once
   * and evicts nothing. A value already kept under the key is returned too.
   */
  put(key: string, value: T, bytes: number): T[] {
    const out: T[] = [];
    const old = this.take(key);
    if (old !== undefined && old !== value) out.push(old);
    if (bytes > this.maxBytes || this.maxCount < 1) return [...out, value];
    this.entries.set(key, { value, bytes });
    this.total += bytes;
    for (const k of this.entries.keys()) {
      if (this.total <= this.maxBytes && this.entries.size <= this.maxCount) break;
      out.push(this.take(k)!);
    }
    return out;
  }

  /** Remove and return everything. */
  drain(): T[] {
    const out = [...this.entries.values()].map((e) => e.value);
    this.entries.clear();
    this.total = 0;
    return out;
  }
}
