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
