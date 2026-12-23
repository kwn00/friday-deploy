/** 픽셀아트 스프라이트: 외부 이미지 없이 문자 그리드(art.ts) → 오프스크린 캔버스로 구워서 사용 */
import { CHARACTER_IDS, ENEMY_IDS, FIELD_ITEM_KINDS, SHOT_KINDS, type CharacterId, type EnemyId, type FieldItemKind, type ShotKind } from '@friday-deploy/shared';
import { CHARACTER_ART, ENEMY_ALT, ENEMY_ART, ENEMY_CAST, GEM_ART, ITEM_ART, MISC_ART, PAL, PIZZA, SHOT_ART } from './art';
import { rowsToPixels, shadePixels, shadowPixels, type Pixels } from './shade';

export type Sprite = HTMLCanvasElement;

export function fromPixels(p: Pixels): Sprite {
  const c = document.createElement('canvas');
  c.width = Math.max(1, p.w);
  c.height = Math.max(1, p.h);
  if (p.w > 0 && p.h > 0) {
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(p.w, p.h);
    img.data.set(p.data);
    ctx.putImageData(img, 0, 0);
  }
  return c;
}

/** 글자 격자 그림을 굽는다. 0.7.0 부터는 굽는 순간 음영을 더한다 (shade.ts: 그래픽 기준 B) */
export function bake(rows: readonly string[], shade = true): Sprite {
  const raw = rowsToPixels(rows, PAL);
  return fromPixels(shade ? shadePixels(raw) : raw);
}

/** 발밑 그림자 (폭에 맞춘 납작한 타원). 같은 폭은 하나만 굽는다 */
const shadows = new Map<number, Sprite>();
function shadowFor(w: number): Sprite {
  const sw = Math.max(4, Math.round(w * 0.8));
  let s = shadows.get(sw);
  if (!s) shadows.set(sw, (s = fromPixels(shadowPixels(sw, sw >= 16 ? 4 : 3))));
  return s;
}

/**
 * 진화한 투사체 뒤에 까는 빛: 둥글게 번지는 옅은 빛 (세 단계로 끊어서 픽셀 느낌을 살린다). 그림 바로 옆은 조금 더 밝다
 */
function glow(src: Sprite, color: string, pad = 3): Sprite {
  const w = src.width;
  const h = src.height;
  const size = Math.max(w, h) + pad * 2;
  const ox = (size - w) >> 1;
  const oy = (size - h) >> 1;
  const mask = src.getContext('2d')!.getImageData(0, 0, w, h).data;
  const solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < w && y < h && mask[(y * w + x) * 4 + 3]! > 0;
  const r = parseInt(color.slice(1, 3), 16);
  const g = parseInt(color.slice(3, 5), 16);
  const b = parseInt(color.slice(5, 7), 16);
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const out = ctx.createImageData(size, size);
  const R = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx = x - ox;
      const sy = y - oy;
      // 그림 바로 옆은 조금 더 밝게 (모양을 따라 빛이 붙는다)
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if (solid(sx + dx, sy + dy)) near = true;
      const d = Math.hypot(x + 0.5 - R, y + 0.5 - R) / R;
      const a = d < 0.55 ? (near ? 0.6 : 0.42) : d < 0.8 ? 0.24 : d < 1 ? 0.1 : 0;
      const i = (y * size + x) * 4;
      out.data[i] = r;
      out.data[i + 1] = g;
      out.data[i + 2] = b;
      out.data[i + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(out, 0, 0);
  return c;
}

/** 피해 숫자용 숫자 0~9 (3×5 픽셀 글꼴) */
const DIGIT_FONT = [
  ['111', '101', '101', '101', '111'],
  ['010', '110', '010', '010', '111'],
  ['111', '001', '111', '100', '111'],
  ['111', '001', '111', '001', '111'],
  ['101', '101', '111', '001', '001'],
  ['111', '100', '111', '001', '111'],
  ['111', '100', '111', '101', '111'],
  ['111', '001', '010', '010', '010'],
  ['111', '101', '111', '101', '111'],
  ['111', '101', '111', '001', '111'],
] as const;

/** 숫자 하나: 글자 색 ch, 둘레 한 칸은 외곽선 (5×7). 이웃한 숫자는 외곽선 한 칸이 겹치게 4칸씩 띄워 놓는다 */
export function digitRows(d: number, ch: string): string[] {
  const g = DIGIT_FONT[d]!;
  const rows: string[] = [];
  for (let y = -1; y <= 5; y++) {
    let row = '';
    for (let x = -1; x <= 3; x++) {
      const on = (yy: number, xx: number): boolean => g[yy]?.[xx] === '1';
      if (on(y, x)) row += ch;
      else {
        let near = false;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (on(y + oy, x + ox)) near = true;
        row += near ? 'k' : '.';
      }
    }
    rows.push(row);
  }
  return rows;
}
/** 빼기 표시 (숫자와 같은 5×7 칸) */
const MINUS = ['.....', '.....', 'kkkkk', 'krrrk', 'kkkkk', '.....', '.....'];
/** 숫자 사이 간격 (논리 픽셀) */
export const DIGIT_ADVANCE = 4;

/** 맞힌 자리에 잠깐 번쩍이는 작은 별 두 장면 (흰 → 노랑) */
const SPARK = [
  ['..w..', '..w..', 'wwwww', '..w..', '..w..'],
  ['y...y', '.y.y.', '..w..', '.y.y.', 'y...y'],
];

function flip(src: Sprite): Sprite {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d')!;
  ctx.translate(src.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(src, 0, 0);
  return c;
}

/** 같은 모양을 한 가지 색으로 칠한 복사본. alpha 가 1 이면 실루엣, 1 보다 작으면 원래 그림 위에 색을 덧입힌다 */
function tint(src: Sprite, color: string, alpha = 1): Sprite {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}

/** 피격 순간에 번쩍이는 흰색 실루엣 */
const whiten = (src: Sprite): Sprite => tint(src, '#ffffff');
/** 코드 프리즈에 얼어 있는 동안의 얼음빛 */
const freeze = (src: Sprite): Sprite => tint(src, '#89dceb', 0.6);

/** 레코드의 값마다 같은 변환 (적 종류별, 투사체 종류별 스프라이트) */
function mapSprites<K extends string, V = Sprite>(keys: readonly K[], fn: (k: K) => V): Record<K, V> {
  const out = {} as Record<K, V>;
  for (const k of keys) out[k] = fn(k);
  return out;
}

/** 시전하는 장면이 있는 적 */
const CASTERS = ENEMY_IDS.filter((id) => ENEMY_CAST[id] !== undefined);

/** 걷는 그림 4장 (art.ts 의 DEV_FRAMES), 오른쪽과 왼쪽 */
export interface DevSprites {
  r: Sprite[];
  l: Sprite[];
}

export interface SpriteSet {
  /** 캐릭터별 개발자 그림 (0.9.0) */
  dev: Record<CharacterId, DevSprites>;
  enemy: Record<EnemyId, Sprite>;
  /** 걷는 두 번째 장면 (1.0.0). 크기는 enemy 와 같다 */
  enemyAlt: Record<EnemyId, Sprite>;
  /** 공격을 준비하는 장면 (1.2.0). 예고하고 때리는 적만 있다 */
  enemyCast: Partial<Record<EnemyId, Sprite>>;
  /** 피격 순간의 흰색 실루엣 */
  enemyHit: Record<EnemyId, Sprite>;
  /** 얼어 있는 적 (얼음빛을 덧입힌 것) */
  enemyFrozen: Record<EnemyId, Sprite>;
  duck: Sprite;
  /** 코드 리뷰의 오리와 그 뒤에 까는 빛 */
  reviewer: Sprite;
  reviewerGlow: Sprite;
  /** 방해 금지 모드의 초승달 */
  moon: Sprite;
  /** 경험치: 색 단계(0 파랑, 1 초록, 2 금빛)별 */
  gems: [Sprite, Sprite, Sprite];
  /** 투사체·소환물 (SHOT_KINDS 의 종류별) */
  shots: Record<ShotKind, Sprite>;
  /** 왼쪽으로 날아가는 카나리아 (좌우를 뒤집은 것) */
  canaryL: Sprite;
  grave: Sprite;
  heal: Sprite;
  /** 필드 아이템 (피자는 적이 떨어뜨리는 회복 아이템과 같은 그림) */
  items: Record<FieldItemKind, Sprite>;
  /** 발밑 그림자: 적 종류별, 캐릭터, 경험치 */
  enemyShadow: Record<EnemyId, Sprite>;
  devShadow: Sprite;
  gemShadow: Sprite;
  /** 진화한 무기의 투사체 뒤에 까는 빛 (종류별 색) */
  shotGlow: Record<ShotKind, Sprite>;
  /** 피해 숫자 0~9: 보통(흰색)과 치명타(노랑, 조금 크게 키운다) */
  digits: Sprite[];
  critDigits: Sprite[];
  /** 내가 깎인 양 (분홍. 치명타처럼 크게): 숫자 0~9 다음에 빼기 표시 */
  hurtDigits: Sprite[];
  /** 결전의 원인: 다른 아이템보다 크게 */
  causeBig: Sprite;
  /** 맞힌 자리의 작은 별 (두 장면) */
  spark: [Sprite, Sprite];
}

/** 진화한 무기의 빛 색 (투사체 종류별. 재료 무기와 같은 그림이라도 진화한 것은 이 빛을 두른다) */
export const EVO_GLOW: Record<ShotKind, string> = {
  log: '#f9e2af',
  regex: '#f9e2af',
  ai: '#f5c2e7',
  book: '#f9e2af',
  rollback: '#f38ba8',
  ping: '#89dceb',
  packet: '#89b4fa',
  bomb: '#cba6f7',
  canary: '#f9e2af',
  owl: '#b4befe',
  cat: '#f5c2e7',
  drill: '#a6e3a1',
  breakpoint: '#89b4fa',
  socket: '#94e2d5',
  watch: '#94e2d5',
};

/** 몸이 큰 졸개: 떼로 맞으면 화면이 하얀 덩어리가 되므로 얼굴이 남을 만큼만 희게 번쩍인다 */
const BIG_MINIONS: ReadonlySet<EnemyId> = new Set<EnemyId>(['tech_debt', 'cobol']);

/** @param dev 캐릭터별 걷는 그림 (테마의 모자를 얹은 것. themes.ts 의 devFrames. 없으면 기본 그림) */
export function loadSprites(dev: (c: CharacterId) => readonly (readonly string[])[] = (c) => CHARACTER_ART[c]): SpriteSet {
  const devFor = (c: CharacterId): DevSprites => {
    const r = dev(c).map((f) => bake(f));
    return { r, l: r.map(flip) };
  };
  const enemy = mapSprites(ENEMY_IDS, (id) => bake(ENEMY_ART[id]));
  const shots = mapSprites(SHOT_KINDS, (k) => bake(SHOT_ART[k]));
  const reviewer = bake(MISC_ART.reviewer);
  return {
    dev: mapSprites(CHARACTER_IDS, devFor),
    enemy,
    enemyAlt: mapSprites(ENEMY_IDS, (id) => bake(ENEMY_ALT[id])),
    enemyCast: mapSprites(CASTERS, (id) => bake(ENEMY_CAST[id]!)),
    enemyHit: mapSprites(ENEMY_IDS, (id) => (BIG_MINIONS.has(id) ? tint(enemy[id], '#ffffff', 0.55) : whiten(enemy[id]))),
    enemyFrozen: mapSprites(ENEMY_IDS, (id) => freeze(enemy[id])),
    duck: bake(MISC_ART.duck),
    reviewer,
    reviewerGlow: glow(reviewer, '#cba6f7'),
    moon: bake(MISC_ART.moon),
    gems: [bake(GEM_ART[0]), bake(GEM_ART[1]), bake(GEM_ART[2])],
    shots,
    canaryL: flip(shots.canary),
    grave: bake(MISC_ART.grave),
    heal: bake(PIZZA),
    items: mapSprites(FIELD_ITEM_KINDS, (k) => bake(ITEM_ART[k])),
    enemyShadow: mapSprites(ENEMY_IDS, (id) => shadowFor(enemy[id].width)),
    devShadow: shadowFor(12),
    gemShadow: shadowFor(6),
    shotGlow: mapSprites(SHOT_KINDS, (k) => glow(shots[k], EVO_GLOW[k])),
    digits: DIGIT_FONT.map((_, d) => bake(digitRows(d, 'w'), false)),
    critDigits: DIGIT_FONT.map((_, d) => bake(digitRows(d, 'y'), false)),
    hurtDigits: [...DIGIT_FONT.map((_, d) => bake(digitRows(d, 'r'), false)), bake(MINUS, false)],
    causeBig: bake(ITEM_ART.cause),
    spark: [bake(SPARK[0]!, false), bake(SPARK[1]!, false)],
  };
}

/** 정수 배율로 키운 복사본 (보간 없이 → 픽셀이 또렷하게 유지된다) */
export function upscale(src: Sprite, k: number): Sprite {
  const c = document.createElement('canvas');
  c.width = src.width * k;
  c.height = src.height * k;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** 스프라이트 세트 전체를 현재 화면 배율로 미리 키워 둔다. 그리는 순간에는 1:1 복사만 하면 된다. */
export function scaleSprites(set: SpriteSet, k: number): SpriteSet {
  const up = (s: Sprite): Sprite => upscale(s, k);
  return {
    dev: mapSprites(CHARACTER_IDS, (c) => {
      const d = set.dev[c];
      return { r: d.r.map(up), l: d.l.map(up) };
    }),
    enemy: mapSprites(ENEMY_IDS, (id) => up(set.enemy[id])),
    enemyAlt: mapSprites(ENEMY_IDS, (id) => up(set.enemyAlt[id])),
    enemyCast: mapSprites(CASTERS, (id) => up(set.enemyCast[id]!)),
    enemyHit: mapSprites(ENEMY_IDS, (id) => up(set.enemyHit[id])),
    enemyFrozen: mapSprites(ENEMY_IDS, (id) => up(set.enemyFrozen[id])),
    duck: up(set.duck),
    reviewer: up(set.reviewer),
    reviewerGlow: up(set.reviewerGlow),
    moon: up(set.moon),
    gems: [up(set.gems[0]), up(set.gems[1]), up(set.gems[2])],
    shots: mapSprites(SHOT_KINDS, (kind) => up(set.shots[kind])),
    canaryL: up(set.canaryL),
    grave: up(set.grave),
    heal: up(set.heal),
    items: mapSprites(FIELD_ITEM_KINDS, (k) => up(set.items[k])),
    enemyShadow: mapSprites(ENEMY_IDS, (id) => up(set.enemyShadow[id])),
    devShadow: up(set.devShadow),
    gemShadow: up(set.gemShadow),
    shotGlow: mapSprites(SHOT_KINDS, (kind) => up(set.shotGlow[kind])),
    digits: set.digits.map(up),
    // 치명타 숫자는 한 단계 크게 (보통 숫자의 1.5배쯤. 픽셀이 또렷하게 정수 배율로)
    critDigits: set.critDigits.map((s) => upscale(s, k + Math.max(1, k >> 1))),
    hurtDigits: set.hurtDigits.map((s) => upscale(s, k + Math.max(1, k >> 1))),
    causeBig: upscale(set.causeBig, k + Math.max(1, k >> 1)),
    spark: [up(set.spark[0]), up(set.spark[1])],
  };
}

/** 화면(HUD, 메뉴)과 같은 글꼴 순서 (style.css 의 --font. 같은지는 font.test.ts 가 본다) */
const UI_FONT = "'Friday Pixel', 'Galmuri11', 'DungGeunMo', 'NeoDunggeunmo', ui-monospace, 'SF Mono', Menlo, Consolas, 'D2Coding', monospace";
/** 닉네임 글자 크기 (논리 픽셀). 실제로는 이것에 가장 가까운 12 의 배수로 그린다 */
const LABEL_SIZE = 7;
/** 픽셀 글꼴의 격자: 글자 크기가 이것의 배수(기기 픽셀)일 때만 또렷하다 */
const FONT_GRID = 12;

/**
 * 머리 위 닉네임용 글자 스프라이트.
 * 다른 스프라이트처럼 저해상도로 그려서 키우지 않고, 화면 해상도로 바로 그린다 (HUD 글자와 같은 방식):
 * 한글은 12픽셀 격자가 있어야 읽히는데, 논리 픽셀로 12 면 캐릭터보다 커진다.
 * 굵은 글자로 쓰지 않는다: 굵은 글꼴에는 게임 문구의 글자만 있어서 이름 한가운데의 글자가 다른 글꼴로 나온다.
 * 어두운 테두리를 둘러 적이나 배경 글자 위에서도 읽힌다. 테두리도 글꼴의 픽셀에 맞게 여덟 쪽으로 밀어 찍는다.
 * 닉네임은 서버가 정리한 문자열이고 캔버스에 그리기만 하므로 마크업으로 해석될 일이 없다.
 * @param scale 논리 픽셀 하나가 차지하는 기기 픽셀 수 (돌려주는 스프라이트는 이미 그 크기다. 더 키우지 않는다)
 */
export function labelSprite(text: string, color: string, scale: number): Sprite {
  const dot = Math.max(1, Math.ceil((LABEL_SIZE * scale) / FONT_GRID - 0.5));
  const size = FONT_GRID * dot;
  const edge = Math.max(2, dot);
  const font = `${size}px ${UI_FONT}`;
  const c = document.createElement('canvas');
  const probe = c.getContext('2d')!;
  probe.font = font;
  c.width = Math.max(1, Math.ceil(probe.measureText(text).width) + edge * 2);
  c.height = Math.ceil(size * 1.25) + edge * 2;
  const ctx = c.getContext('2d')!;
  ctx.font = font;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#11111b';
  for (let dx = 0; dx <= edge * 2; dx += dot) for (let dy = 0; dy <= edge * 2; dy += dot) ctx.fillText(text, dx, size + dy);
  ctx.fillStyle = color;
  ctx.fillText(text, edge, edge + size);
  return c;
}

/** 글자를 저해상도로 그린 스프라이트 (키우면 픽셀아트 느낌이 유지된다) */
export function textSprite(text: string, color: string): Sprite {
  const c = document.createElement('canvas');
  const probe = c.getContext('2d')!;
  probe.font = '8px monospace';
  c.width = Math.max(1, Math.ceil(probe.measureText(text).width) + 1);
  c.height = 10;
  const ctx = c.getContext('2d')!;
  ctx.font = '8px monospace';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 8);
  return c;
}
