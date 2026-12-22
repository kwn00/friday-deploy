/**
 * 바닥 타일과 소품 (1.0.0). 바닥 칸 하나(32 논리 픽셀)의 무늬를 몇 가지 미리 구워 두고, 칸마다 좌표 해시로 하나를 고른다.
 * 사무실은 카펫 타일, 지하실은 돌벽돌. 소품(머그잔, 포스트잇, 물웅덩이 등)은 가끔 하나씩, 흐리게 놓는다.
 * 캔버스를 쓰지 않는 순수 함수라 단위 테스트로 결과를 검사할 수 있다 (render.ts 가 캔버스에 옮긴다).
 */
import type { Pixels } from './shade';

/** 바닥 칸 하나의 크기 (논리 픽셀) */
export const FLOOR_TILE = 32;
/** 칸 무늬 가짓수 (바둑판 두 색마다) */
export const TILE_VARIANTS = 4;

/** 바닥 무늬의 종류 */
export type FloorTexture = 'carpet' | 'stone';

export interface TileColors {
  /** 바둑판 밝은 칸 */
  base: string;
  /** 바둑판 어두운 칸 */
  tile: string;
  /** 칸 모서리 점과 이음매의 밝은 쪽 */
  dot: string;
  texture: FloorTexture;
}

type RGB = [number, number, number];

const hex = (c: string): RGB => {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const mixRGB = (a: RGB, b: RGB, k: number): RGB => [
  Math.round(a[0] + (b[0] - a[0]) * k),
  Math.round(a[1] + (b[1] - a[1]) * k),
  Math.round(a[2] + (b[2] - a[2]) * k),
];

const BLACK: RGB = [8, 8, 14];

/** 칸 무늬마다 같은 모양이 나오도록 하는 작은 난수 (mulberry32) */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 바닥 칸 하나의 픽셀. dark 는 바둑판의 어두운 칸인지, variant 는 무늬 번호 (0 ~ TILE_VARIANTS-1).
 * 색은 바닥 색 세 가지에서 만든다 (테마가 바닥 색만 바꿔도 무늬가 따라간다)
 */
export function floorTilePixels(c: TileColors, dark: boolean, variant: number): Pixels {
  const N = FLOOR_TILE;
  const data = new Uint8ClampedArray(N * N * 4);
  const fill = hex(dark ? c.tile : c.base);
  const dot = hex(c.dot);
  const light = mixRGB(fill, dot, 0.45);
  const shadow = mixRGB(fill, BLACK, 0.28);
  const speck = mixRGB(fill, dot, 0.6);
  const pit = mixRGB(fill, BLACK, 0.4);
  const put = (x: number, y: number, col: RGB): void => {
    const i = (y * N + x) * 4;
    data[i] = col[0];
    data[i + 1] = col[1];
    data[i + 2] = col[2];
    data[i + 3] = 255;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) put(x, y, fill);
  const r = rng(0x5eed + variant * 977 + (dark ? 31 : 0) + (c.texture === 'stone' ? 7919 : 0));

  if (c.texture === 'carpet') {
    // 카펫 타일: 위·왼쪽 이음매는 밝게, 아래·오른쪽은 어둡게. 결 따라 아주 옅은 점
    for (let i = 0; i < N; i++) {
      put(i, 0, light);
      put(0, i, light);
      put(i, N - 1, shadow);
      put(N - 1, i, shadow);
    }
    for (let k = 0; k < 34; k++) {
      const x = 1 + Math.floor(r() * (N - 2));
      const y = 1 + Math.floor(r() * (N - 2));
      put(x, y, r() < 0.6 ? speck : pit);
    }
    // 무늬 3: 카펫 결이 한 줄 눌린 자국
    if (variant === 3) for (let x = 6; x < 22; x++) put(x, 20, shadow);
  } else {
    // 돌벽돌: 두 줄로 쌓고 아랫줄은 반 칸 어긋나게. 줄눈은 어둡게, 벽돌 윗면은 밝게
    const mortar = mixRGB(fill, BLACK, 0.45);
    for (let row = 0; row < 2; row++) {
      const top = row * 16;
      const off = row === 0 ? 0 : 8;
      for (let x = 0; x < N; x++) {
        put(x, top, mortar);
        if (top + 1 < N) put(x, top + 1, light);
      }
      for (const bx of [off, off + 16]) {
        const xx = bx % N;
        for (let y = top; y < top + 16; y++) put(xx, y, mortar);
        for (let y = top + 1; y < top + 16; y++) put((xx + N - 1) % N, y, shadow);
      }
    }
    for (let k = 0; k < 26; k++) {
      const x = Math.floor(r() * N);
      const y = Math.floor(r() * N);
      put(x, y, r() < 0.5 ? speck : pit);
    }
    // 무늬 2: 금 간 벽돌, 무늬 3: 이끼가 낀 줄눈
    if (variant === 2) {
      let x = 5 + Math.floor(r() * 6);
      for (let y = 3; y < 13; y++) {
        put(x, y, mortar);
        if (r() < 0.5) x += r() < 0.5 ? -1 : 1;
      }
    }
    if (variant === 3) {
      const moss: RGB = mixRGB(fill, [70, 130, 80], 0.45);
      for (let x = 10; x < 22; x++) if (r() < 0.7) put(x, 16, moss);
      for (let x = 11; x < 20; x++) if (r() < 0.4) put(x, 17, moss);
    }
  }
  return { w: N, h: N, data };
}

/** 바닥에 놓는 소품 (글자 격자, art.ts 의 팔레트). 흐리게 그린다 */
export const FLOOR_PROPS = {
  office: [
    // 식은 커피 머그잔
    ['.kkkkk...', 'kwwwwwkk.', 'kwnnnwk.k', 'kwwwwwk.k', 'kwwwwwkk.', '.kkkkk...'],
    // 포스트잇
    ['kkkkkkk', 'kyyyyyk', 'kynnnyk', 'kyyyyyk', 'kynnyyk', 'kYYYYYk', 'kkkkkkk'],
    // 구겨진 종이
    ['.kkk.', 'kwlwk', 'klwlk', 'kwllk', '.kkk.'],
    // 볼펜
    ['......kk', '.....kbk', '....kbk.', '...kbk..', '..kbk...', '.kwk....', 'kk......'],
  ],
  christmas: [
    // 선물 상자
    ['...k.k...', '..kekek..', 'kkkkekkkk', 'kgggegggk', 'keeeeeeek', 'kgggegggk', 'kgggegggk', 'kkkkkkkkk'],
    // 지팡이 사탕
    ['.kkkk.', 'kwewek', 'kek.kw', 'kwk.k.', 'kek...', 'kwk...', 'kek...', '.k....'],
    // 코코아 머그잔
    ['.kkkkk...', 'kqqqqqkk.', 'kwwwwwk.k', 'kwewewk.k', 'kwwwwwkk.', '.kkkkk...'],
    // 구겨진 종이
    ['.kkk.', 'kwlwk', 'klwlk', 'kwllk', '.kkk.'],
  ],
  newyear: [
    // 복주머니: 주름 잡힌 입을 금색 끈으로 묶었다 (자석·빨간 경험치·버그와 헷갈리지 않게 가라앉은 빨강, 다리처럼 삐져나온 곳 없이)
    ['.kkkkkkk.', 'kRERERERk', '.kRERERk.', '..kYYYkk.', '.kRRRRkYk', 'kRRRRRRYk', 'kRRYYRRYk', 'kRRYYRRRk', '.kEEEEEk.', '..kkkkk..'],
    // 떡국 그릇
    ['...kkkkkkk...', '.kkvWWvvWWkk.', 'kvWWvYYvvvvvk', 'kvvvvvGvWWvvk', 'kllvWWvvvvllk', 'knlllllllllnk', '.kBllBBllBnk.', '..knnnnnnnk..', '...kkkkkkk...'],
    // 새해 달력: 1일
    ['.k.k.k.k.', 'kRRRRRRRk', 'kEEEEEEEk', 'kvvvvvvvk', 'kvvvEvvvk', 'kvvEEvvvk', 'kvvvEvvvk', 'kvvvEvvvk', 'kvvvvvvvk', 'kkkkkkkkk'],
    // 방패연: 가운데에 구멍, 아래로 실
    ['kkkkkkkkk', 'kvRRRRRvk', 'kvvRRRvvk', 'kvvkkkvvk', 'kvvk.kvvk', 'kvvkkkvvk', 'kBvvvvvBk', 'kBBvvvBBk', 'kkkkkkkkk', '....n....', '.....n...', '....n....'],
  ],
  basement: [
    // 물웅덩이
    ['..kkkkk...', '.kbbbbbkk.', 'kbwbbbbbbk', '.kbbbbbbk.', '..kkkkkk..'],
    // 금
    ['k.....', '.k....', '.kk...', '...k..', '...kk.', '.....k'],
    // 버려진 펀치 카드
    ['kkkkkkkkk', 'ktktttktk', 'kttkttttk', 'ktttktktk', 'kkkkkkkkk'],
    // 이끼
    ['..Z.Z..', '.ZgZgZ.', 'ZgZZZgZ'],
  ],
} satisfies Record<string, string[][]>;

export type PropSet = keyof typeof FLOOR_PROPS;
