/**
 * 0.7.0 그래픽 기준 (B 음영 리마스터): 손으로 그린 글자 격자 그림에 굽는 순간 음영을 더한다.
 * 그림(art.ts)은 그대로 두고, 빛은 왼쪽 위에서 온다고 보고 테두리 안쪽 한 줄에 밝은 톤·어두운 톤을 얹는다.
 * 바깥 테두리도 한 가지 검정이 아니라 안쪽 색의 아주 어두운 톤으로 바꿔 덜 딱딱해 보이게 한다 (셀렉티브 아웃라인).
 * 캔버스를 쓰지 않는 순수 함수라 단위 테스트로 결과를 검사할 수 있다 (sprites.ts 가 캔버스에 옮긴다).
 */

/** RGBA 픽셀 (한 픽셀에 4바이트, 줄 순서) */
export interface Pixels {
  w: number;
  h: number;
  data: Uint8ClampedArray;
}

/** 외곽선 색 (art.ts 의 'k') */
const OUTLINE: readonly [number, number, number] = [0x11, 0x11, 0x1b];
/** 빛과 그늘의 색과 세기 (시안 B 와 같은 값) */
const LIGHT: readonly [number, number, number] = [255, 250, 235];
const DARK: readonly [number, number, number] = [30, 20, 60];
const LIGHT_K = 0.3;
const DARK_K = 0.34;
/** 셀렉티브 아웃라인: 빛을 받는 쪽(위·왼쪽) 테두리와 그늘 쪽(아래·오른쪽) 테두리의 색 */
const RIM_LIGHT: readonly [number, number, number] = [20, 16, 40];
const RIM_DARK: readonly [number, number, number] = [8, 6, 18];
const RIM_LIGHT_K = 0.62;
const RIM_DARK_K = 0.82;

const hex = (c: string): [number, number, number] => {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** 글자 격자를 RGBA 픽셀로 (팔레트에 없는 글자와 '.' 은 투명) */
export function rowsToPixels(rows: readonly string[], pal: Readonly<Record<string, string>>): Pixels {
  const h = rows.length;
  const w = Math.max(0, ...rows.map((r) => r.length));
  const data = new Uint8ClampedArray(w * h * 4);
  const cache = new Map<string, [number, number, number]>();
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const col = pal[row[x]!];
      if (!col) continue;
      let rgb = cache.get(col);
      if (!rgb) cache.set(col, (rgb = hex(col)));
      const i = (y * w + x) * 4;
      data[i] = rgb[0];
      data[i + 1] = rgb[1];
      data[i + 2] = rgb[2];
      data[i + 3] = 255;
    }
  });
  return { w, h, data };
}

/** a 에서 b 쪽으로 k 만큼 섞은 색 */
const mix = (a: ArrayLike<number>, ai: number, b: readonly number[], k: number): [number, number, number] => [
  Math.round(a[ai]! + (b[0]! - a[ai]!) * k),
  Math.round(a[ai + 1]! + (b[1]! - a[ai + 1]!) * k),
  Math.round(a[ai + 2]! + (b[2]! - a[ai + 2]!) * k),
];

/**
 * 자동 음영. 원본은 바꾸지 않고 새 픽셀을 돌려준다.
 * - 안쪽 색: 위 가장자리(위가 테두리나 빈칸)는 밝게, 아래 가장자리는 어둡게. 왼쪽 가장자리는 그림의 위쪽 45% 에서만 밝게,
 *   오른쪽 가장자리는 아래쪽 50% 에서만 어둡게 (모든 가장자리를 칠하면 베개처럼 부풀어 보인다).
 * - 바깥 테두리('k' 중에 빈칸과 맞닿은 것): 안쪽 색의 아주 어두운 톤. 빛 쪽은 조금 덜 어둡게.
 * - 눈·입처럼 그림 안쪽에 있는 'k' 는 그대로 둔다.
 */
export function shadePixels(src: Pixels): Pixels {
  const { w, h, data: s } = src;
  const out = new Uint8ClampedArray(s);
  const at = (x: number, y: number): number => (x >= 0 && y >= 0 && x < w && y < h ? (y * w + x) * 4 : -1);
  const empty = (i: number): boolean => i < 0 || s[i + 3] === 0;
  const isK = (i: number): boolean => i >= 0 && s[i + 3] !== 0 && s[i] === OUTLINE[0] && s[i + 1] === OUTLINE[1] && s[i + 2] === OUTLINE[2];
  const inner = (i: number): boolean => !empty(i) && !isK(i);
  const put = (i: number, c: [number, number, number]): void => {
    out[i] = c[0];
    out[i + 1] = c[1];
    out[i + 2] = c[2];
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = at(x, y);
      if (empty(i)) continue;
      const up = at(x, y - 1);
      const dn = at(x, y + 1);
      const lf = at(x - 1, y);
      const rt = at(x + 1, y);
      if (isK(i)) {
        if (!(empty(up) || empty(dn) || empty(lf) || empty(rt))) continue;
        // 이 테두리의 아래·오른쪽에 안쪽 색이 있으면 빛을 받는 쪽 (그림의 위·왼쪽 테두리)
        const lit = [rt, dn].find(inner);
        const shaded = [lf, up].find(inner);
        if (lit !== undefined && shaded === undefined) put(i, mix(s, lit, RIM_LIGHT, RIM_LIGHT_K));
        else if (shaded !== undefined || lit !== undefined) put(i, mix(s, (shaded ?? lit)!, RIM_DARK, RIM_DARK_K));
        continue;
      }
      const edge = (j: number): boolean => empty(j) || isK(j);
      const lt = edge(up) || (edge(lf) && y < h * 0.45);
      const rb = edge(dn) || (edge(rt) && y >= h * 0.5);
      if (lt && !rb) put(i, mix(s, i, LIGHT, LIGHT_K));
      else if (rb && !lt) put(i, mix(s, i, DARK, DARK_K));
    }
  }
  return { w, h, data: out };
}

/**
 * 발밑 그림자 (픽셀 타원): 폭 w, 높이 h 의 반투명 어두운 타원. 그림 아래에 깔아 땅에 서 있는 것처럼 보이게 한다.
 * 가장자리는 더 옅게 해서 딱딱한 띠처럼 보이지 않게 한다.
 */
export function shadowPixels(w: number, h: number, alpha = 0.32): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  const rx = w / 2;
  const ry = h / 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = ((x + 0.5 - rx) / rx) ** 2 + ((y + 0.5 - ry) / ry) ** 2;
      if (d > 1) continue;
      const i = (y * w + x) * 4;
      data[i] = 0x0b;
      data[i + 1] = 0x0b;
      data[i + 2] = 0x14;
      data[i + 3] = Math.round(255 * alpha * (d > 0.55 ? 0.6 : 1));
    }
  }
  return { w, h, data };
}
