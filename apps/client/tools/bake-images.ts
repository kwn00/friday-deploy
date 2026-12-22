/**
 * 링크 미리보기 그림과 앱 아이콘을 굽는다: apps/client/public 의 share.png, icon-*.png, apple-touch-icon.png
 *
 *   npx tsx apps/client/tools/bake-images.ts
 *
 * 게임과 같은 그림(art.ts)·음영(shade.ts)·바닥(floor.ts)을 그대로 쓰고, 정수 배율로만 키운다. 외부 그림이나 글꼴은 쓰지 않는다
 * (로고 글자도 아래의 5×7 픽셀 글꼴이다). 브라우저가 필요 없고, 같은 그림이면 언제나 같은 파일이 나온다.
 * 구운 PNG 를 저장소에 함께 둔다: 캐릭터나 버그의 그림을 크게 바꿨을 때만 다시 돌리면 된다 (빌드할 때 돌지 않는다).
 */
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { CHARACTER_ART, ENEMY_ART, GEM_ART, PAL, SHOT_ART } from '../src/art';
import { FLOOR_PROPS, FLOOR_TILE, TILE_VARIANTS, floorTilePixels } from '../src/floor';
import { rowsToPixels, shadePixels, shadowPixels, type Pixels } from '../src/shade';
import { THEMES } from '../src/themes';

const { ui, floor } = THEMES.default;

/** 그림판: 겹치는 반투명은 그 자리에서 섞고, 끝까지 불투명하다 */
class Board {
  readonly data: Uint8ClampedArray;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.data = new Uint8ClampedArray(w * h * 4).fill(255);
  }
  put(x: number, y: number, r: number, g: number, b: number, a = 1): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    [r, g, b].forEach((c, k) => (this.data[i + k] = Math.round(this.data[i + k]! * (1 - a) + c * a)));
  }
  /** 왼쪽 위 (x, y) 에 그림을 k 배로 얹는다. flip: 좌우 뒤집기 */
  blit(p: Pixels, x: number, y: number, k = 1, flip = false, alpha = 1): void {
    for (let v = 0; v < p.h * k; v++) {
      for (let u = 0; u < p.w * k; u++) {
        const px = Math.floor(u / k);
        const i = (Math.floor(v / k) * p.w + (flip ? p.w - 1 - px : px)) * 4;
        const a = (p.data[i + 3]! / 255) * alpha;
        if (a > 0) this.put(x + u, y + v, p.data[i]!, p.data[i + 1]!, p.data[i + 2]!, a);
      }
    }
  }
  /** 바닥: 게임과 같은 카펫 칸 (칸마다 다른 무늬) */
  carpet(ox = 0, oy = 0): void {
    for (let ty = 0; ty * FLOOR_TILE + oy < this.h; ty++) {
      for (let tx = 0; tx * FLOOR_TILE + ox < this.w; tx++) {
        this.blit(floorTilePixels(floor, (tx + ty) % 2 === 1, (tx * 7 + ty * 3) % TILE_VARIANTS), tx * FLOOR_TILE + ox, ty * FLOOR_TILE + oy);
      }
    }
  }
  /** 가운데에서 멀어질수록 어둡게 (가운데의 캐릭터가 눈에 들어오게). 픽셀 느낌이 살게 몇 단계로 끊는다 */
  vignette(cx: number, cy: number, r: number, color: readonly [number, number, number], strength: number, steps = 5): void {
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const d = Math.min(1, Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r);
        const a = (Math.floor(d * steps) / steps) * strength;
        if (a > 0) this.put(x, y, ...color, a);
      }
    }
  }
}

const art = (rows: readonly string[]): Pixels => shadePixels(rowsToPixels(rows, PAL));
const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** 로고 글자 (5×7). 쓰는 글자만 있다 */
const FONT: Record<string, string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
};
/** 타이틀의 로고와 같은 색: 노란 글자에 빨간 그림자, 그 아래 검은 그림자 */
function logo(b: Board, text: string, cx: number, y: number, k: number): void {
  const w = (text.length * 6 - 1) * k;
  const x0 = Math.round(cx - w / 2);
  for (const [off, color] of [
    [2, ui.line],
    [1, ui.red],
    [0, ui.yellow],
  ] as const) {
    [...text].forEach((ch, n) => {
      const rows = FONT[ch];
      if (!rows) throw new Error(`로고 글꼴에 없는 글자: ${ch}`);
      b.blit(rowsToPixels(rows.map((r) => r.replaceAll('#', 'X')), { X: color }), x0 + n * 6 * k + off, y + off, k);
    });
  }
}

/** 발밑 그림자를 깔고 그림을 세운다. (x, y) 는 발밑 가운데 */
function stand(b: Board, p: Pixels, x: number, y: number, flip = false): void {
  const sw = Math.max(4, Math.round(p.w * 0.8));
  const sh = shadowPixels(sw, sw >= 16 ? 4 : 3);
  b.blit(sh, x - (sw >> 1), y - (sh.h >> 1));
  b.blit(p, x - (p.w >> 1), y - p.h, 1, flip);
}

/* ───────────── PNG (팔레트 그림) ─────────────
 * 색이 256 가지 이하인 픽셀 그림이라 한 픽셀에 1바이트(팔레트 번호)로 적으면 트루컬러 PNG 보다 훨씬 작다 */

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function chunk(type: string, body: Uint8Array): Buffer {
  const td = Buffer.concat([Buffer.from(type, 'latin1'), body]);
  let c = 0xffffffff;
  for (const v of td) c = CRC[(c ^ v) & 255]! ^ (c >>> 8);
  const out = Buffer.alloc(td.length + 8);
  out.writeUInt32BE(body.length, 0);
  td.copy(out, 4);
  out.writeUInt32BE((c ^ 0xffffffff) >>> 0, td.length + 4);
  return out;
}

/** 그림판을 k 배로 키운 PNG */
function png(b: Board, k: number): Buffer {
  const colors = new Map<number, number>();
  const w = b.w * k;
  const h = b.h * k;
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (Math.floor(y / k) * b.w + Math.floor(x / k)) * 4;
      const key = (b.data[i]! << 16) | (b.data[i + 1]! << 8) | b.data[i + 2]!;
      let n = colors.get(key);
      if (n === undefined) colors.set(key, (n = colors.size));
      raw[y * (w + 1) + 1 + x] = n;
    }
  }
  if (colors.size > 256) throw new Error(`색이 ${colors.size} 가지라 팔레트에 들어가지 않는다 (256 까지)`);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 3, 0, 0, 0], 8);
  const plte = Buffer.from([...colors.keys()].flatMap((c) => [c >> 16, (c >> 8) & 255, c & 255]));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('PLTE', plte),
    chunk('IDAT', deflateSync(raw, { level: 9, memLevel: 9 })),
    chunk('IEND', new Uint8Array()),
  ]);
}

/* ───────────── 링크 미리보기 (1200×630 = 120×63 을 10배로) ─────────────
 * 대화창에서는 손톱만 하게 줄어들어 보인다: 게임 화면을 그대로 찍으면 캐릭터가 점이 되므로, 같은 그림으로 크게 새로 놓는다 */

function share(): Board {
  const b = new Board(120, 63);
  b.carpet(-4, -8);
  for (const [n, x, y] of [
    [0, 5, 20],
    [1, 107, 17],
    [2, 41, 57],
  ] as const) b.blit(art(FLOOR_PROPS.office[n]!), x, y, 1, false, 0.5);
  b.vignette(60, 38, 72, rgb(ui.line), 0.7);
  logo(b, 'FRIDAY', 60, 3, 2);
  logo(b, 'DEPLOY', 60, 20, 2);
  // 양옆에서 몰려오는 버그: [x, y(발밑), 뒤집기]
  const stage: [readonly string[], number, number, boolean?][] = [
    [ENEMY_ART.bug, 9, 14],
    [ENEMY_ART.null_ptr, 111, 14, true],
    [ENEMY_ART.bug_red, 16, 33],
    [ENEMY_ART.typo, 106, 34, true],
    [ENEMY_ART.merge_conflict, 9, 49],
    [ENEMY_ART.mem_leak, 112, 51, true],
    [ENEMY_ART.bug, 19, 61],
    [ENEMY_ART.bug_red, 102, 61, true],
    // 캐릭터 넷: 왼쪽 둘은 왼쪽을, 오른쪽 둘은 오른쪽을 본다
    [CHARACTER_ART.senior[0]!, 34, 54, true],
    [CHARACTER_ART.junior[0]!, 51, 57, true],
    [CHARACTER_ART.devops[0]!, 69, 57],
    [CHARACTER_ART.startup[0]!, 86, 54],
  ];
  // 뒤에 있는 것부터 그린다 (겹치면 앞의 것이 위에)
  for (const [rows, x, y, flip] of stage.sort((p, q) => p[2] - q[2])) stand(b, art(rows), x, y, flip);
  // 날아가는 것과 떨어진 경험치
  for (const [rows, x, y] of [
    [SHOT_ART.log, 19, 43],
    [SHOT_ART.ai, 95, 42],
    [GEM_ART[0], 57, 56],
    [GEM_ART[1], 26, 55],
    [GEM_ART[2], 88, 55],
  ] as const) b.blit(art(rows), x, y);
  return b;
}

/* ───────────── 앱 아이콘 ─────────────
 * 신입 개발자의 얼굴과 노트북 (다리는 아래로 잘린다). 칸 수를 크기마다 다르게 해서 언제나 정수 배율로 키운다 */

/** size: 그림판 한 변. k: 캐릭터 배율. top: 얼굴 위의 빈 칸 */
function icon(size: number, k: number, top: number): Board {
  const b = new Board(size, size);
  b.carpet(-(FLOOR_TILE - (size % FLOOR_TILE) / 2) % FLOOR_TILE, -6);
  // 머리 뒤의 은은한 빛, 가장자리는 어둡게
  const glow = rgb(ui.purple);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size * 0.45) / (size * 0.5);
      const a = d < 0.55 ? 0.42 : d < 0.72 ? 0.3 : d < 0.88 ? 0.18 : d < 1.02 ? 0.08 : 0;
      if (a > 0) b.put(x, y, ...glow, a);
    }
  }
  const dev = art(CHARACTER_ART.junior[0]!);
  b.blit(dev, Math.round((size - dev.w * k) / 2), top, k);
  return b;
}

const OUT = new URL('../public/', import.meta.url);
const files: [string, Buffer][] = [
  ['share.png', png(share(), 10)],
  ['icon-512.png', png(icon(64, 4, 12), 8)],
  ['icon-192.png', png(icon(64, 4, 12), 3)],
  // 기기가 동그라미 등으로 잘라 쓰는 아이콘: 얼굴이 가운데 원(지름 80%) 안에 들어가게 조금 작게
  ['icon-maskable-512.png', png(icon(64, 3, 19), 8)],
  // 아이폰 홈 화면 (모서리는 아이폰이 둥글린다)
  ['apple-touch-icon.png', png(icon(60, 4, 9), 3)],
];
for (const [name, body] of files) {
  writeFileSync(new URL(name, OUT), body);
  console.log(name, `${body.readUInt32BE(16)}×${body.readUInt32BE(20)}`, `${(body.length / 1024).toFixed(1)}KB`);
}
