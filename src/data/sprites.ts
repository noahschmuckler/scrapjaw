/**
 * All art is palette-indexed text bitmaps. One character = one pixel:
 * '.' is transparent, 0-9 then a-v index the shared 32-color palette.
 * The atlas is packed from these at load (see render/atlas.ts) and the
 * sprite viewer page (sprites.html) shows every entry.
 */
export const PALETTE = [
  '#0b0d1a', '#151a30', '#232a47', '#343d5c', '#4b5676', '#6b7694', '#949db5', '#c6cbd9', // 0-7 navy to pale
  '#ffffff', '#3a2f2c', '#5a463c', '#7d6450', '#a38a68', '#c9b37e', '#f1e08a', '#ffb347', // 8 white, 9-d browns/scrap, e yellow, f orange
  '#e2622e', '#a8321f', '#ff2e6c', '#ff7aa8', '#5ef2ff', '#2ab8e6', '#1f6fd1', '#1b3f8f', // g-h reds, i-j enemy pink, k-n player/cell blues
  '#7df29a', '#2fa36b', '#1c5c4c', '#9a6cf0', '#5b3aa8', '#ffd700', '#3d4a3f', '#6d7a5c', // o-q greens, r-s purples, t gold, u-v olive
];

export const PAL_CHARS = '0123456789abcdefghijklmnopqrstuv';
export const pal = (ch: string): string => PALETTE[PAL_CHARS.indexOf(ch)];

/** 8x8 cell tiles, keyed by material id. */
export const TILES: Record<string, string[]> = {
  glass: [
    '55555555',
    '53336335',
    '53363335',
    '53633335',
    '56333365',
    '53333635',
    '53336335',
    '55555555',
  ],
  plating: [
    '44444443',
    '45444453',
    '44444443',
    '44444443',
    '44444443',
    '44444443',
    '45444453',
    '33333332',
  ],
  hullblock: [
    'bbbbbbba',
    'baaaaaa9',
    'baaaaaa9',
    'baabbaa9',
    'baabbaa9',
    'baaaaaa9',
    'baaaaaa9',
    'a9999999',
  ],
  girder: [
    'vvvvvvvu',
    'vv1111vu',
    'v1v11v1u',
    'v11vv11u',
    'v11vv11u',
    'v1v11v1u',
    'vv1111vu',
    'uuuuuuuu',
  ],
  fuel: [
    '9hhhhhh9',
    'hggggggh',
    'hgffffgh',
    'hggggggh',
    'hgf9f9gh',
    'hg9f9fgh',
    'hggggggh',
    '9hhhhhh9',
  ],
  reactor: [
    'ssssssss',
    'srrrrrrs',
    'srsllsrs',
    'srlkklrs',
    'srlkklrs',
    'srsllsrs',
    'srrrrrrs',
    'ssssssss',
  ],
  armor: [
    '55555554',
    '54444443',
    '54644643',
    '54444443',
    '54444443',
    '54644643',
    '54444443',
    '43333332',
  ],
};

/** Crack overlays drawn over a tile under 66% and under 33% hp. */
export const CRACKS: string[][] = [
  [
    '........',
    '..0.....',
    '...0....',
    '...00...',
    '.....0..',
    '.....0..',
    '........',
    '........',
  ],
  [
    '.0....0.',
    '..0..0..',
    '...00...',
    '0..00...',
    '.00..0..',
    '..0..00.',
    '.0.....0',
    '........',
  ],
];

export const SPRITES: Record<string, string[]> = {
  core: [
    '.......66.......',
    '......6776......',
    '......6kk6......',
    '.....56kk65.....',
    '.....567765.....',
    '....45677654....',
    '...4456dd6544...',
    '..445f6dd6f544..',
    '.44556dddd65544.',
    '.45566deed66554.',
    '4556.6deed6.6554',
    '455..66dd66..554',
    '44...5.66.5...44',
    '4....3.55.3....4',
    '................',
    '................',
  ],
};

/** 3x5 pixel font. */
export const FONT: Record<string, string> = {
  '0': '####.##.##.####', '1': '.#.##..#..#.###', '2': '###..#####..###', '3': '###..####..####',
  '4': '#.##.####..#..#', '5': '####..###..####', '6': '####..####.####', '7': '###..#..#..#..#',
  '8': '####.#####.####', '9': '####.####..####',
  A: '####.#####.##.#', B: '##.#.###.#.###.', C: '####..#..#..###', D: '##.#.##.##.###.',
  E: '####..##.#..###', F: '####..##.#..#..', G: '####..#.##.####', H: '#.##.#####.##.#',
  I: '###.#..#..#.###', J: '..#..#..##.####', K: '#.##.###.#.##.#', L: '#..#..#..#..###',
  M: '#.#######.##.##', N: '##.#.##.##.##.#', O: '####.##.##.####', P: '####.#####..#..',
  Q: '####.##.####..#', R: '####.###.#.##.#', S: '.###...#...###.', T: '###.#..#..#..#.',
  U: '#.##.##.##.####', V: '#.##.##.##.#.#.', W: '#.##.#######.##', X: '#.##.#.#.#.##.#',
  Y: '#.##.#.#..#..#.', Z: '###..#.#.#..###',
  '.': '.............#.', ':': '....#.....#....', '-': '......###......', '/': '..#..#.#.#..#..',
  '%': '#.#..#.#.#..#.#', '+': '....#.###.#....', x: '...#.#.#.#.#...', ' ': '...............',
};
