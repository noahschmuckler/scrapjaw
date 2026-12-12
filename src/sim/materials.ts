import data from '../data/materials.json';

export interface Material {
  id: string;
  hp: number;
  scrap: number;
  cells: number;
  sparks: number;
  tonnage: number;
  blast?: { radius: number; damage: number; fuse: number };
  /** Only Ram (Smash) damage can hurt it. */
  ramOnly?: boolean;
  /** Cells that do something each step (see sim/occupants.ts). */
  behavior?: 'turret' | 'bay' | 'shieldgen' | 'core' | 'cache' | 'vent' | 'grab' | 'nest' | 'shutter';
  /** Shattering one cracks its neighbours. */
  brittle?: boolean;
  /** Grows back next to living cells of the same kind. */
  regrow?: boolean;
  /** Bounces bullets back; only blasts, beams and the Smash break it. */
  mirror?: boolean;
}

export const MATERIALS = data as Material[];

function mat(id: string): number {
  const i = MATERIALS.findIndex((m) => m.id === id);
  if (i < 0) throw new Error(`unknown material ${id}`);
  return i;
}

export const EMPTY = 0;
export const GLASS = mat('glass');
export const PLATING = mat('plating');
export const HULLBLOCK = mat('hullblock');
export const GIRDER = mat('girder');
export const FUEL = mat('fuel');
export const REACTOR = mat('reactor');
export const ARMOR = mat('armor');
export const TURRET = mat('turret');
export const BAY = mat('bay');
export const SHIELDGEN = mat('shieldgen');
export const BOSSCORE = mat('bosscore');
export const CACHE = mat('cache');
export const ICE = mat('ice');
export const PIPE = mat('pipe');
export const VENT = mat('vent');
export const GRAB = mat('grab');
export const FLESH = mat('flesh');
export const NEST = mat('nest');
export const SHUTTER = mat('shutter');
export const MIRROR = mat('mirror');
export const BULKHEAD = mat('bulkhead');
