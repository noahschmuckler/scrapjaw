import { CRACKS, PAL_CHARS, PALETTE, SPRITES, TILES } from '../data/sprites';
import { MATERIALS } from '../sim/materials';

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function blit(ctx: CanvasRenderingContext2D, rows: string[], x: number, y: number): void {
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < rows[r].length; c++) {
      const i = PAL_CHARS.indexOf(rows[r][c]);
      if (i < 0) continue;
      ctx.fillStyle = PALETTE[i];
      ctx.fillRect(x + c, y + r, 1, 1);
    }
  }
}

export interface Atlas {
  /** Row = material index, column = damage stage (0 pristine, 1 under 66%, 2 under 33%), then a white silhouette. */
  tiles: HTMLCanvasElement;
  sprites: Record<string, HTMLCanvasElement>;
  /** White silhouettes of each sprite, for hit flashes. */
  flash: Record<string, HTMLCanvasElement>;
}

/** The Core sprite for a hull and paint job: [normal, white flash]. */
export function coreLook(coreId: string, map: Record<string, string>): [HTMLCanvasElement, HTMLCanvasElement] {
  const rows = (SPRITES[coreId === 'maw' ? 'core' : 'core_' + coreId] ?? SPRITES.core).map((r) => [...r].map((ch) => map[ch] ?? ch).join(''));
  const c = makeCanvas(16, 16), f = makeCanvas(16, 16);
  blit(c.getContext('2d')!, rows, 0, 0);
  blit(f.getContext('2d')!, rows.map((r) => r.replace(/[^.]/g, '8')), 0, 0);
  return [c, f];
}

export function buildAtlas(): Atlas {
  const tiles = makeCanvas(32, MATERIALS.length * 8);
  const tctx = tiles.getContext('2d')!;
  MATERIALS.forEach((m, mi) => {
    const rows = TILES[m.id];
    if (!rows) return;
    for (let stage = 0; stage < 3; stage++) {
      blit(tctx, rows, stage * 8, mi * 8);
      if (stage > 0) blit(tctx, CRACKS[stage - 1], stage * 8, mi * 8);
    }
    // Column 3: white silhouette, for telegraph and hit flashes.
    blit(tctx, rows.map((r) => r.replace(/[^.]/g, '8')), 24, mi * 8);
  });
  const sprites: Record<string, HTMLCanvasElement> = {};
  const flash: Record<string, HTMLCanvasElement> = {};
  for (const [name, rows] of Object.entries(SPRITES)) {
    const c = makeCanvas(rows[0].length, rows.length);
    blit(c.getContext('2d')!, rows, 0, 0);
    sprites[name] = c;
    const f = makeCanvas(c.width, c.height);
    blit(f.getContext('2d')!, rows.map((r) => r.replace(/[^.]/g, '8')), 0, 0);
    flash[name] = f;
    // Mirrored copy for left-hand graft slots.
    const m = makeCanvas(c.width, c.height);
    blit(m.getContext('2d')!, rows.map((r) => [...r].reverse().join('')), 0, 0);
    sprites[name + '_l'] = m;
  }
  return { tiles, sprites, flash };
}
