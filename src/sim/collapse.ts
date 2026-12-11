import { COLS, FLAG_ANCHOR, ROWS, World } from './world';

const N = COLS * ROWS;

/**
 * Structural collapse: flood-fill from anchor cells; anything solid that the fill
 * never reaches is no longer supported and is returned as connected components.
 *
 * The fill is incremental. It is throttled by a node budget per sim step rather
 * than by wall-clock time, so the result is identical on every machine (a time
 * budget would make runs irreproducible).
 */
export class Collapse {
  private readonly visited = new Uint8Array(N);
  private readonly queue = new Int32Array(N);
  private head = 0;
  private tail = 0;
  private running = false;
  private dirty = false;

  /** Call whenever a cell is removed. */
  request(): void {
    this.dirty = true;
  }

  /** Call whenever cells are added mid-fill (a Slab settling): the fill restarts. */
  restart(): void {
    this.running = false;
    this.dirty = true;
  }

  /** Cells still waiting in the fill queue (debug overlay). */
  get pending(): number {
    return this.running ? this.tail - this.head : this.dirty ? 1 : 0;
  }

  /** Returns unsupported components when a fill completes, otherwise null. */
  step(world: World, budget: number): Int32Array[] | null {
    const { mat, flags } = world;
    const { visited, queue } = this;
    if (!this.running) {
      if (!this.dirty) return null;
      this.dirty = false;
      this.running = true;
      visited.fill(0);
      this.head = this.tail = 0;
      for (let i = 0; i < N; i++) {
        // The first and last rows are the edges of the streamed window: whatever crosses them
        // is held up by structure we cannot see, so they count as anchors too.
        if (mat[i] !== 0 && (flags[i] & FLAG_ANCHOR || i < COLS || i >= N - COLS)) {
          visited[i] = 1;
          queue[this.tail++] = i;
        }
      }
      budget -= N >> 4;
    }
    while (this.head < this.tail && budget-- > 0) {
      const i = queue[this.head++];
      const c = i % COLS;
      if (c > 0) this.visit(mat, i - 1);
      if (c < COLS - 1) this.visit(mat, i + 1);
      if (i >= COLS) this.visit(mat, i - COLS);
      if (i < N - COLS) this.visit(mat, i + COLS);
    }
    if (this.head < this.tail) return null;
    this.running = false;

    const out: Int32Array[] = [];
    for (let i = 0; i < N; i++) {
      if (mat[i] === 0 || visited[i]) continue;
      // Gather one unsupported component (reuses the queue as scratch space).
      let h = 0;
      let t = 0;
      visited[i] = 1;
      queue[t++] = i;
      while (h < t) {
        const j = queue[h++];
        const c = j % COLS;
        if (c > 0 && mat[j - 1] !== 0 && !visited[j - 1]) (visited[j - 1] = 1), (queue[t++] = j - 1);
        if (c < COLS - 1 && mat[j + 1] !== 0 && !visited[j + 1]) (visited[j + 1] = 1), (queue[t++] = j + 1);
        if (j >= COLS && mat[j - COLS] !== 0 && !visited[j - COLS]) (visited[j - COLS] = 1), (queue[t++] = j - COLS);
        if (j < N - COLS && mat[j + COLS] !== 0 && !visited[j + COLS]) (visited[j + COLS] = 1), (queue[t++] = j + COLS);
      }
      out.push(queue.slice(0, t));
    }
    return out;
  }

  private visit(mat: Uint8Array, i: number): void {
    if (mat[i] !== 0 && !this.visited[i]) {
      this.visited[i] = 1;
      this.queue[this.tail++] = i;
    }
  }
}
