/** Every number worth turning in ASCENT. Distances are cells, speeds are cells per second, times are frames at 60 Hz. */
export const TUNE = {
  ship: {
    hull: 3, iframes: 80, accel: 88, drag: 6.5, yMax: 13, hw: 0.62, hl: 0.75, hitR: 0.72,
    /** Nose against a bulwark: how hard the ship slides toward its nearer edge, and the pull of the stick in choosing which. */
    slip: 105, slipBias: 2.5,
  },
  money: { start: 160, scrap: 1, retry: 110 },
  climb: { base: 5.4, perRound: 0.35, max: 8 },
  gun: { every: 7, dmg: 1, speed: 58 },
  smash: {
    frames: 19, chargedFrames: 15, speed: 38, radius: 2.1, chargedRadius: 0.9,
    /** Frames the shield outlasts the dash: it is always drawn for exactly as long as it protects. */
    linger: 7,
    chargeDelay: 8, chargeFrames: 40, cooldown: 58, cdMin: 14,
    /** Cooldown frames given back per thing broken: a good line through a wreck chains. */
    refund: 1.1,
    engineDmg: 13,
    /** What the ball's teeth take off each bulwark plate in reach, per frame: a tap, times (1 + 1.6) charged, plus each Ram mark; and in a Rampage. */
    bite: 5, biteRam: 0.35, grind: 13,
    /** Extra shield frames once the teeth are in plate, so that what you undercut does not land on you as it opens. */
    biteLinger: 26,
  },
  meter: { max: 70, perCell: 2, perOrb: 1, frames: 420 },
  chain: { frames: 150 },
  blast: { tank: 2.7, mortar: 2.4 },
  bulwark: { hp: 30, engineHp: 34, score: 2500, heap: 0.4 },
  moth: { hp: 4, lunaHp: 22, lunaHeap: 0.4, awake: 3, near: 30, litFrames: 40, wakeFrames: 64, speed: 8, every: 100, dive: 20, heap: 0.035 },
  orb: { speed: 13 },
  queen: { every: 3, hp: 460, perRound: 170, smash: 16 },
  fall: { gravity: 15, max: 21, start: 8, every: 230, perRound: 14 },
  /** heap: pieces of scrap in a rich find; the chances of one are crateHeap, bulwark.heap, moth.heap and moth.lunaHeap. */
  pickup: { reach: 4.2, fall: 2.4, mend: 14, crateHeap: 0.05, heap: 7 },
  round: { length: 285, perRound: 25, quiet: 26, ahead: 92, exit: 300, intro: 640, outro: 130 },
};

export type SlotKind = 'nose' | 'wing' | 'flank' | 'aft';
export const SLOTS: { kind: SlotKind; x: number; y: number; label: string }[] = [
  { kind: 'nose', x: 0, y: 0.95, label: 'N' }, { kind: 'wing', x: -0.95, y: 0, label: 'W' }, { kind: 'wing', x: 0.95, y: 0, label: 'W' },
  { kind: 'flank', x: -0.6, y: -0.5, label: 'F' }, { kind: 'flank', x: 0.6, y: -0.5, label: 'F' }, { kind: 'aft', x: 0, y: -0.9, label: 'A' },
];
/** The grafts that made the climb: hp is how many hits each one soaks. At 0 it stays on and works, but soaks no more until mended. */
export const GRAFTS: Record<string, { name: string; slot: SlotKind; hp: number; color: number; text: string }> = {
  vulcan: { name: 'VULCAN POD', slot: 'wing', hp: 3, color: 0x5ef2ff, text: 'RAPID STREAM' },
  saw: { name: 'SAW WING', slot: 'wing', hp: 4, color: 0xff7aa8, text: 'SHREDS WHAT IT TOUCHES' },
  scatter: { name: 'SCATTER MAW', slot: 'nose', hp: 3, color: 0xffb347, text: 'CLOSE-RANGE FAN' },
  rail: { name: 'RAIL LANCE', slot: 'nose', hp: 2, color: 0xb18cff, text: 'PIERCES A WHOLE LANE' },
  ram: { name: 'WRECKING RAM', slot: 'nose', hp: 4, color: 0xffffff, text: 'BIGGER, LONGER SMASH' },
  mortar: { name: 'MORTAR RACK', slot: 'flank', hp: 3, color: 0xff8a3c, text: 'BLASTS AN AREA' },
  coil: { name: 'MAGNET COIL', slot: 'flank', hp: 3, color: 0x7df29a, text: 'LONG VACUUM' },
  plate: { name: 'PLATE RACK', slot: 'aft', hp: 5, color: 0x949db5, text: 'TAKES HITS FIRST' },
};
