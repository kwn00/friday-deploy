/**
 * 스프라이트 그림: 글자 격자 (글자 하나 = 픽셀 하나, 색은 PAL). '.' 은 투명하다.
 * 화면(DOM)을 쓰지 않아서 단위 테스트에서 모양을 검사할 수 있다. 캔버스로 굽는 것은 sprites.ts 가 한다.
 * 작은 것은 손으로 그렸고, 큰 보스는 도형(Pixels)으로 그린 뒤 바깥에 테두리를 두른다 (손으로 그린 것과 같은 모양새).
 */
import type { CharacterId, EnemyId, FieldItemKind, ShotKind } from '@friday-deploy/shared';

export const PAL: Record<string, string> = {
  k: '#11111b', // 외곽선
  w: '#eff1f5',
  s: '#f5c9a6', // 피부
  h: '#5c4033', // 머리
  b: '#89b4fa',
  B: '#5a7fd6',
  r: '#f38ba8',
  R: '#c9516f',
  g: '#a6e3a1',
  G: '#3b7a4a',
  y: '#f9e2af',
  Y: '#d9a441',
  o: '#fab387',
  O: '#d9773f',
  p: '#cba6f7',
  P: '#8f6fd1',
  c: '#94e2d5',
  l: '#bac2de',
  n: '#7f849c',
  m: '#585b70',
  d: '#45475a',
  t: '#d8c7a0', // 오래된 PC 베이지
  T: '#b3a07a',
  e: '#e64553', // 진한 빨강 (빨간 버그, 월요일 아침의 눈)
  E: '#8f1d33',
  z: '#24482c', // 아주 어두운 초록 (머지 지옥)
  f: '#f5c2e7', // 분홍 (멀티스레드의 실)
  u: '#74c7ec', // 서버 불빛 (모놀리스)
  j: '#b4befe', // 연보라 (버그 떼의 날개)
  q: '#9a6a43', // 나무 (보물상자)
  Q: '#5e3a24',
  x: '#1c1220', // 월요일 아침의 몸 (거의 검정)
  X: '#3d2a44',
  // 1.0.0 그림 다시 그리기: 재질마다 중간·그늘 톤
  a: '#d99a7a', // 피부 그늘
  C: '#4a68a8', // 청바지
  D: '#2f4478', // 청바지 그늘
  H: '#3b2a22', // 갈색 머리 그늘
  v: '#e8e1d0', // 흰 셔츠
  V: '#a89a86', // 셔츠·머리 그늘 (회갈색)
  F: '#c4673a', // 주황 그늘
  K: '#2b2b3d', // 짙은 회색 (헤드폰·헤드셋)
  L: '#e6e9f2', // 흰머리 밝은 곳
  M: '#7b5a3c', // 카디건 그늘
  Z: '#1f5f3a', // 짙은 초록 (비니)
  W: '#ffffff',
};

/** 캐릭터 그림의 크기 (1.0.0): 폭 14, 높이 16. 오른쪽을 본다 (왼쪽으로 갈 때는 뒤집어 그린다) */
export const DEV_W = 14;
export const DEV_H = 16;
/** 걷는 그림 장수 */
export const DEV_FRAMES = 4;

/*
 * 캐릭터 (1.0.0 다시 그림): 머리 8줄 + 몸 5줄 + 다리 3줄. 걷기는 4장이다:
 * 0 왼발 앞 · 1 지나가기(몸이 한 칸 내려온다) · 2 오른발 앞 · 3 지나가기. 서 있을 때는 0번.
 */
type Parts = { head: string[]; torso: string[] };
const LEGS_CONTACT_A = ['...kCCkkCDk...', '..kCDk..kCDk..', '..kWwk...kWwk.'];
const LEGS_CONTACT_B = ['...kCDkkCCk...', '...kCDkkCDk...', '..kWwkk.kWwk..'];
const LEGS_PASS_A = ['...kCDkCDk....', '...kWwkWwk....'];
const LEGS_PASS_B = ['....kCDkCDk...', '....kWwkWwk...'];
const BLANK = '.'.repeat(14);

function frames(p: Parts): string[][] {
  const up = [...p.head, ...p.torso];
  return [
    [...up, ...LEGS_CONTACT_A],
    [BLANK, ...up, ...LEGS_PASS_A],
    [...up, ...LEGS_CONTACT_B],
    [BLANK, ...up, ...LEGS_PASS_B],
  ];
}

// 신입: 헤드폰, 갈색 머리, 파란 후드티(끈), 노트북
const JUNIOR = frames({
  head: [
    '....kKKKKk....',
    '...kkhhhhkk...',
    '..khhhhhhhhk..',
    '.kKhhHhhhhhhk.',
    '.kKhHsssssshk.',
    '.kKHssskssksk.',
    '.kKasssssssk..',
    '..kkasssssk...',
  ],
  torso: [
    '..kBbbbbbbbk..',
    '.kBbbwbbwbbbk.',
    '.kBslllllllsk.',
    '..kknnnnnnnk..',
    '...kBbbbbBk...',
  ],
});

// 시니어: 흰머리(옆만), 안경, 갈색 카디건 + 흰 셔츠, 커피 머그
const SENIOR = frames({
  head: [
    '..............',
    '....kkkkkk....',
    '...kLLLLLLkk..',
    '..kLlllllLLLk.',
    '..klllsssssk..',
    '..klsKwKKwKsk.',
    '..kVasLllLsk..',
    '...kkalllk....',
  ],
  torso: [
    '..kqqvvvvqqk..',
    '.kqqqvvvvqqqk.',
    '.kMqqqvvqkwwk.',
    '.kMsqqvvqkwwkk',
    '..kMqqvvqMkk..',
  ],
});

// 스타트업: 거꾸로 쓴 주황 모자, 주황 후드티, 에너지 드링크
const STARTUP = frames({
  head: [
    '...kkkkk......',
    '..kOoooookk...',
    '.kOooooooook..',
    'kkkkhhhhhhhk..',
    '..khhssssshk..',
    '..khssksskssk.',
    '..kasssssssk..',
    '...kkasssak...',
  ],
  torso: [
    '..kOoooooook..',
    '.kOooyoooyook.',
    '.kOosoooookgk.',
    '..kFoooooookk.',
    '...kFoooooFk..',
  ],
});

// 데브옵스: 비니, 헤드셋 마이크, 초록 후드티, 무전기
const DEVOPS = frames({
  head: [
    '.....kkk......',
    '...kkZZZkk....',
    '..kZGZGZGZk...',
    '.kZGZGZGZGZk..',
    '.kKXXssssXXk..',
    '.kKXssksskssk.',
    '.kKassssssk...',
    '..kkKKKKnk....',
  ],
  torso: [
    '..kGgggggggk..',
    '.kGggwgggwggk.',
    '.kGgggggggkdk.',
    '..kGggggggkck.',
    '...kGggggGkk..',
  ],
});


/** 캐릭터별 걷는 그림 4장 */
export const CHARACTER_ART: Record<CharacterId, string[][]> = {
  junior: JUNIOR,
  senior: SENIOR,
  startup: STARTUP,
  devops: DEVOPS,
};

/** 같은 그림을 글자(색)만 바꿔서 */
function recolor(rows: readonly string[], map: Record<string, string>): string[] {
  return rows.map((row) => Array.from(row, (ch) => map[ch] ?? ch).join(''));
}

/**
 * 큰 그림을 도형으로 그리는 작은 도구. 좌표는 픽셀 칸, 도형은 칸의 가운데가 안에 들면 칠한다.
 * outline() 은 칠한 곳 바로 바깥(상하좌우로 붙은 투명한 칸)을 테두리 색으로 칠한다.
 */
class Pixels {
  private g: string[][];
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.g = Array.from({ length: h }, () => Array<string>(w).fill('.'));
  }
  get(x: number, y: number): string {
    return this.g[y]?.[x] ?? '.';
  }
  set(x: number, y: number, c: string): this {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.g[y]![x] = c;
    return this;
  }
  rect(x: number, y: number, w: number, h: number, c: string): this {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c);
    return this;
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: string, only?: string): this {
    for (let j = 0; j < this.h; j++) {
      for (let i = 0; i < this.w; i++) {
        if (((i + 0.5 - cx) / rx) ** 2 + ((j + 0.5 - cy) / ry) ** 2 > 1) continue;
        if (only === undefined || only.includes(this.get(i, j))) this.set(i, j, c);
      }
    }
    return this;
  }
  /** 칸을 하나씩 찍는다: 그림 글자열 그대로 (x, y) 에 겹쳐 놓는다 ('.' 은 건너뛴다) */
  stamp(x: number, y: number, rows: readonly string[]): this {
    rows.forEach((row, j) => Array.from(row).forEach((ch, i) => ch !== '.' && this.set(x + i, y + j, ch)));
    return this;
  }
  outline(c = 'k'): this {
    const edge: [number, number][] = [];
    for (let j = 0; j < this.h; j++) {
      for (let i = 0; i < this.w; i++) {
        if (this.get(i, j) !== '.') continue;
        const near = [this.get(i - 1, j), this.get(i + 1, j), this.get(i, j - 1), this.get(i, j + 1)];
        if (near.some((n) => n !== '.' && n !== c)) edge.push([i, j]);
      }
    }
    for (const [i, j] of edge) this.set(i, j, c);
    return this;
  }
  rows(): string[] {
    return this.g.map((r) => r.join(''));
  }
}

/* ───────────── 적 ───────────── */

/** 버그: 동그란 무당벌레 (1.0.0 다시 그림). 다리가 번갈아 움직인다 */
const BUG = [
    '.k......k.',
    '..k.kk.k..',
    '..kRrrRk..',
    '.kRrrrrrk.',
    'kWkrRRrkWk',
    'kkrrrrrrkk',
    '.krrRRrrk.',
    'k.kRrrRk.k',
    '...kkkk...',
];
const BUG_ALT = [
    '..k....k..',
    '..k.kk.k..',
    '..kRrrRk..',
    'kkRrrrrrkk',
    '.WkrRRrkW.',
    '.krrrrrrk.',
    'kkrrRRrrkk',
    '..kRrrRk..',
    '...kkkk...',
];

/** NullPointerException: 떠다니는 유령 (아래 자락이 번갈아 흔들린다) */
const NULL_PTR = [
    '..kkkkkk..',
    '.kWwwwwwk.',
    'kWwwwwwwlk',
    'kwkkwwkklk',
    'kwkWwwkWlk',
    'kwwwwwwwlk',
    'kwwwkkwwlk',
    'klwwwwwwlk',
    'klwlwwlwlk',
    'kl.klk.klk',
    '.k..k...k.',
];
const NULL_PTR_ALT = [
    '..kkkkkk..',
    '.kWwwwwwk.',
    'kWwwwwwwlk',
    'kwkkwwkklk',
    'kwkWwwkWlk',
    'kwwwwwwwlk',
    'kwwwkkwwlk',
    'klwwwwwwlk',
    'kllwwlwwlk',
    'k.klk.klk.',
    '..k...k...',
];

/** Merge Conflict: 빨강/초록 반쪽 덩어리 (1.0.0: 몸을 움츠리며 눈을 깜빡인다) */
const MERGE_CONFLICT = [
    '...kkkkkkkk...',
    '..krrrrggggk..',
    '.krrrrrgggggk.',
    'krrWwrrggWwggk',
    'krrwkrrggkwggk',
    'krrrrrrggggggk',
    'krrkrrkkggkggk',
    'kRrrkkrggkkgGk',
    'kRRrrrrggggGGk',
    '.kRRrrrgggGGk.',
    '..kRRRRGGGGk..',
    '...kkkkkkkk...',
];
const MERGE_CONFLICT_ALT = [
    '..............',
    '...kkkkkkkk...',
    '..krrrrggggk..',
    '.krrrrrgggggk.',
    'krrkkrrggkkggk',
    'krrrrrrggggggk',
    'krrkrrkkggkggk',
    'kRrrkkrggkkgGk',
    'kRRrrrrggggGGk',
    'kRRRrrrgggGGGk',
    '.kRRRRRGGGGGk.',
    '..kkkkkkkkkk..',
];

/** 왕버그: 왕관을 쓴 큰 버그 (보스) */
function bossBug(cast = false): string[] {
  const p = new Pixels(18, 15);
  p.ellipse(9, 9.5, 5.6, 4.6, 'r');
  p.ellipse(9, 9.5, 5.6, 4.6, 'R', 'r');
  p.ellipse(9, 9, 4.8, 3.8, 'r');
  p.rect(8, 6, 2, 8, 'k'); // 등껍질 가운데 줄
  p.ellipse(9, 4.8, 3.2, 2.1, 'R');
  p.stamp(7, 4, [cast ? 'y.y' : 'w.w']); // 눈
  p.stamp(7, 5, [cast ? 'e.e' : 'k.k']);
  p.stamp(5, 8, ['k......k']); // 등의 점
  p.stamp(5, 11, ['.k....k.']);
  p.stamp(6, 0, ['y.yy.y', 'yYyyYy', '.YYYY.']); // 왕관
  p.outline();
  if (cast) {
    // 급발진: 등껍질을 벌려 날개를 펴고, 다리를 모아 웅크린다
    p.stamp(1, 6, ['.jj..........jj.', 'jllj........jllj', 'jlllj......jlllj', '.jllj......jllj.', '..jj........jj..']);
    p.stamp(2, 13, ['kk..........kk', '.kk........kk.']);
    return p.rows();
  }
  // 다리와 더듬이 (테두리 바깥)
  p.stamp(1, 6, ['k..............k', '.k............k.']);
  p.stamp(0, 10, ['kk..............kk']);
  p.stamp(1, 13, ['.k............k.', 'k..............k']);
  return p.rows();
}

/** Off-by-one: 눈의 높이가 한 칸 어긋난 주황 상자, 배에 +1 */
const OFF_BY_ONE = [
  '..kkkkkkkk..',
  '.kooooooook.',
  'kooooooowwok',
  'koowwooowkok',
  'koowkooooook',
  'kooooooooook',
  'kookoooookok',
  'kokkkookkook',
  'kookoooookok',
  'kOoooooookOk',
  '.kOOOOOOOOk.',
  '..kkkkkkkk..',
];

/** 오타: 맞춤법 검사기의 빨간 물결 밑줄이 붙은 글자 덩어리 */
const TYPO = [
  '..kkkkkk..',
  '.kyyyyyyk.',
  'kyykyykyyk',
  'kyykyykyyk',
  'kyyyyyyyyk',
  'kYyyyyyyYk',
  '.kYYYYYYk.',
  '..kkkkkk..',
  'e...e...e.',
  '.e.e.e.e.e',
  '..e...e...',
];

/** 머지 지옥: 더 크고 어두운 Merge Conflict 에 뿔 */
function mergeHell(rows: readonly string[] = MERGE_CONFLICT): string[] {
  const body = recolor(rows, { r: 'e', R: 'E', g: 'G', G: 'z', w: 'y', W: 'y' });
  const p = new Pixels(16, 15);
  p.stamp(1, 3, body);
  p.stamp(2, 0, ['k..........k', 'okk......kko', '.ook....koo.', '..o......o..']);
  p.stamp(2, 0, ['o..........o']);
  return p.rows();
}

/** 기술 부채: 포스트잇(TODO)이 덕지덕지 붙은 무거운 돌덩이 */
function techDebt(): string[] {
  const p = new Pixels(22, 20);
  p.ellipse(11, 10.5, 10, 9, 'n');
  p.ellipse(11.8, 11.3, 9.2, 8.2, 'm', 'n');
  p.ellipse(10.6, 10, 8.8, 7.8, 'n');
  p.stamp(4, 4, ['yyyyy', 'yYYYy', 'yyyyy', 'yYYy.']); // 포스트잇
  p.stamp(14, 12, ['yyyy', 'YYYy', 'yyyy']);
  p.stamp(6, 9, ['kk....kk', '.ke..ek.', '.ee..ee.']); // 화난 눈
  p.stamp(8, 14, ['kkkkk', 'k...k']);
  p.stamp(15, 5, ['d.', '.d']); // 금
  p.outline();
  return p.rows();
}

/** 깨지는 테스트: 금이 간 시험관. 반은 초록(통과), 반은 빨강(실패) */
const FLAKY_TEST = [
  '...kkkkkk...',
  '...kllllk...',
  '....klwk....',
  '....klwk....',
  '...klllwk...',
  '..kllklllk..',
  '..klllklwk..',
  '.kgggkkeeek.',
  '.kgkgggekek.',
  'kgggggeeeeek',
  'kGGGGGEEEEEk',
  '.kkkkkkkkkk.',
];

/** 스파게티 코드: 엉킨 면 덩어리에 미트볼, 포크가 꽂혀 있다 (보스) */
function spaghetti(cast = false): string[] {
  const p = new Pixels(28, 26);
  p.ellipse(13.5, 15.5, 12.4, 9.6, 'y');
  // 엉킨 면 가닥 (짙은 금색 물결)
  for (let k = 0; k < 6; k++) {
    for (let x = 0; x < 28; x++) {
      const y = Math.round(8.5 + k * 2.3 + 1.4 * Math.sin(x * 0.85 + k * 2.1));
      if (p.get(x, y) === 'y') p.set(x, y, k % 2 ? 'Y' : 'O');
    }
  }
  p.ellipse(12, 8.6, 6.2, 2.4, 'e', 'yYO'); // 소스
  p.ellipse(12.5, 8.3, 4, 1.3, 'r', 'e');
  for (const [cx, cy] of [[5.5, 16.5], [21.5, 18.5], [13.5, 22]] as const) {
    p.ellipse(cx, cy, 2.2, 2, 'E');
    p.ellipse(cx - 0.4, cy - 0.4, 1.4, 1.2, 'e');
  }
  // 화난 눈과 입
  const w = cast ? 'e' : 'w';
  p.stamp(7, 11, ['kk.......kk', '.kkk...kkk.', `.k${w}${w}k.k${w}${w}k.`, `.k${w}kk.kk${w}k.`, '..kk...kk..']);
  // 외칠 때는 입을 크게 벌리고 면발을 뱉는다
  p.stamp(10, 17, cast ? ['kkkkkk', 'kywkyk', 'kykYyk', '.kykk.'] : ['kkkkkk', 'k.kk.k']);
  // 포크
  p.stamp(21, 0, ['l.l.l', 'l.l.l', 'lllll', '.lnl.', '..l..', '..n..', '..l..', '..n..', '..l..']);
  p.outline();
  return p.rows();
}

/** God Class: 왕관을 쓴 거대한 클래스 다이어그램 상자. 필드와 메서드 줄이 끝없이 이어진다 (보스) */
function godClass(cast = false): string[] {
  const p = new Pixels(26, 28);
  p.stamp(9, 0, ['y..y..y.', 'yy.yy.yy', 'yYyyyyYy', 'YYYYYYYY']); // 왕관
  p.rect(1, 4, 24, 23, 'w');
  p.rect(1, 4, 24, 8, 'p');
  p.rect(1, 11, 24, 1, 'P');
  const w = cast ? 'e' : 'w';
  if (cast) p.rect(1, 4, 24, 7, 'P');
  p.stamp(5, 5, ['kk..........kk', '.kkk......kkk.', `.k${w}${w}k....k${w}${w}k.`, `.k${w}yk....ky${w}k.`, '..kk......kk..']); // 눈
  if (!cast) p.stamp(5, 8, ['.kwkk....kkwk.']);
  p.stamp(9, cast ? 8 : 10, cast ? ['.kkkkkk.', 'kkeeeekk', 'kwewwewk'] : ['.kkkkkk.']);
  p.rect(1, 12, 24, 1, 'k');
  // 외칠 때는 필드 줄이 모두 붉게 켜진다
  for (const [y, len] of [[14, 15], [16, 11], [18, 17]] as const) p.rect(3, y, cast ? 20 : len, 1, cast ? 'e' : 'n').set(3, y, 'B');
  p.rect(1, 20, 24, 1, 'k');
  for (const [y, len] of [[22, 13], [24, 18]] as const) p.rect(3, y, len, 1, 'n').set(3, y, 'g');
  p.rect(1, 26, 24, 1, 'l');
  p.outline();
  return p.rows();
}

/** 모놀리스: 불빛이 줄지어 깜빡이는 거대한 검은 서버 덩어리 (보스) */
function monolith(cast = false): string[] {
  const p = new Pixels(24, 32);
  p.rect(3, 1, 18, 27, 'd');
  p.rect(3, 1, 18, 1, 'n');
  p.rect(3, 1, 1, 27, 'n');
  p.rect(19, 2, 2, 26, 'm');
  p.stamp(6, 5, cast ? ['eeee...eeee', 'eyyee.eeyye', '.eeE...Eee.'] : ['eee.....eee', 'EEe.....eEE']); // 붉은 눈
  for (let i = 0; i < 6; i++) {
    const y = 10 + i * 3;
    p.rect(5, y + 1, 14, 1, 'm');
    p.stamp(6, y, [cast ? (i % 2 ? 'ee.eeee.eeee' : 'eeee.ee.ee.e') : i % 2 ? 'u.g..uu' : 'g.u.uu.']);
  }
  p.rect(1, 28, 22, 3, 'm');
  p.rect(1, 28, 22, 1, 'n');
  p.outline();
  return p.rows();
}

/** 월요일 아침: 이빨을 드러낸 검은 자명종 (30분이 지나면 오는 사신. 한 대에 쓰러진다) */
function monday(): string[] {
  const p = new Pixels(22, 24);
  p.ellipse(5, 4.5, 3.6, 2.8, 'X'); // 종 두 개
  p.ellipse(17, 4.5, 3.6, 2.8, 'X');
  p.ellipse(4.6, 3.9, 1.6, 1, 'n', 'X');
  p.ellipse(16.6, 3.9, 1.6, 1, 'n', 'X');
  p.rect(10, 0, 2, 4, 'n'); // 망치
  p.ellipse(11, 13, 9.2, 8.8, 'x');
  p.ellipse(11, 13, 7.2, 6.8, 'X');
  p.ellipse(11, 13, 6.2, 5.8, 'x');
  p.stamp(5, 9, ['ee........ee', '.eee....eee.', '.eeEe..eEee.', '..ee....ee..']); // 화난 붉은 눈
  p.stamp(6, 15, ['eeeeeeeeee', 'ewewwwwwwe', '.e.w..w.e.', '..eeeeee..']); // 이빨
  p.rect(5, 21, 3, 2, 'X'); // 다리
  p.rect(14, 21, 3, 2, 'X');
  p.outline();
  return p.rows();
}


/* ───────────── 0.8.0 레거시 지하실의 적 ───────────── */

/** 죽은 코드: 아무도 부르지 않아 회색으로 굳은 코드 조각. 눈은 X, 입 대신 // */
const DEAD_CODE = [
  '..kkkkkkkk..',
  '.knnnnnnnnk.',
  'knnlnnnnnnnk',
  'knkknnnkknnk',
  'knnkknkkknnk',
  'knkknnnkknnk',
  'knnnnnnnnnnk',
  'knnkknkknnnk',
  'knnnknnknnnk',
  'kmnnnnnnnnmk',
  '.kmmkmmkmmk.',
  '..kk.kk.kk..',
];

/** goto: 아무 데로나 꺾여 뛰어드는 노란 화살표 */
const GOTO = [
  '....kkk...',
  '....kyyk..',
  'kkkkkyyyk.',
  'kyyyyyyyyk',
  'kywkyyyyyk',
  'kykkyyyyk.',
  'kyykYYyk..',
  'kYYkkYYk..',
  'kkk..kk...',
];

/** 주석 처리된 코드: 몸에 // 가 그어진 흐릿한 유령 */
const COMMENTED_OUT = [
  '...kkkk...',
  '..kllllk..',
  '.kllllllk.',
  'klkklkklk.',
  'klkklkklkk',
  'kllllllllk',
  'klnllnllnk',
  'kllnllnllk',
  'klllllllkk',
  'kllkllklk.',
  'kk.kk.kk..',
];

/** 매직 넘버: 몸에 42 가 박힌 보라색 구슬 */
function magicNumber(shine = 0): string[] {
  const p = new Pixels(12, 12);
  p.ellipse(6, 6, 5.5, 5.5, 'p');
  p.ellipse(6.6, 6.6, 5, 5, 'P', 'p');
  p.ellipse(5.6, 5.6, 4.4, 4.4, 'p');
  if (shine === 0) p.set(3, 3, 'w').set(4, 2, 'w');
  else p.set(7, 2, 'w').set(8, 3, 'w'); // 구르면서 반짝임이 옮겨 간다
  p.stamp(3, 5, ['w.w.ww', 'www..w', '..w.w.', '..w.ww']);
  p.outline();
  return p.rows();
}

/** @Deprecated: 빨간 줄이 그어진 채 굴러다니는 낡은 문서 */
function deprecated(): string[] {
  const p = new Pixels(16, 15);
  p.rect(2, 1, 12, 13, 't');
  p.rect(11, 1, 3, 3, 'T');
  p.rect(2, 13, 12, 1, 'T');
  for (const [y, len] of [[3, 7], [5, 9], [7, 8], [9, 9], [11, 6]] as const) p.rect(4, y, len, 1, 'n');
  p.stamp(4, 4, ['kk...kk', 'wk...wk']); // 눈
  for (let i = 0; i < 14; i++) p.set(1 + i, 12 - Math.floor(i * 0.75), 'e'); // 취소선
  p.outline();
  return p.rows();
}

/** COBOL: 구멍이 숭숭 뚫린 펀치 카드 공룡. 느리고 단단하다 */
function cobol(): string[] {
  const p = new Pixels(22, 18);
  p.rect(1, 3, 20, 12, 't');
  p.rect(1, 3, 3, 3, '.'); // 카드의 잘린 귀퉁이
  p.set(4, 3, '.').set(1, 6, '.');
  p.rect(1, 14, 20, 1, 'T');
  for (let x = 5; x < 20; x += 2) for (let y = 8; y < 14; y += 2) if ((x * 7 + y * 3) % 5 < 2) p.set(x, y, 'k');
  p.stamp(5, 4, ['ee......ee', 'wwk.....wwk', 'wkk.....wkk']); // 화난 눈
  p.stamp(14, 0, ['T.T', 'TtT', 'tt.']); // 등의 뿔
  p.stamp(9, 0, ['T.T', 'TtT']);
  p.outline();
  p.stamp(3, 16, ['kk..kk......kk..kk', 'kk..kk......kk..kk']); // 다리
  return p.rows();
}

/** TODO 떼: 날개 달린 노란 포스트잇 (작고 빠르다. 떼로 화면을 가로지른다) */
const TODO_SWARM = ['ll....ll', 'lwkkkkwl', '.kyyyyk.', '.kyekyk.', '.kyyyyk.', '.kYYYYk.', '..kkkk..'];

/** 메인프레임: 테이프 릴 두 개가 눈처럼 돌아가는 거대한 베이지 캐비닛 (보스) */
function mainframe(cast = false): string[] {
  const p = new Pixels(30, 32);
  p.rect(2, 2, 26, 26, 't');
  p.rect(2, 2, 26, 1, 'w');
  p.rect(26, 3, 2, 25, 'T');
  p.rect(4, 4, 22, 11, 'd'); // 릴 창
  for (const cx of [9.5, 20.5]) {
    p.ellipse(cx, 9.5, 4.4, 4.4, 'n');
    p.ellipse(cx, 9.5, 3.4, 3.4, 'm', 'n');
    p.ellipse(cx, 9.5, cast ? 2.6 : 1.5, cast ? 2.6 : 1.5, 'e');
    p.set(Math.floor(cx), 9, cast ? 'y' : 'w');
  }
  p.rect(4, 17, 22, 1, 'T');
  for (let i = 0; i < 10; i++) p.set(5 + i * 2, 19, cast || i % 3 === 2 ? 'e' : i % 3 === 0 ? 'g' : 'y'); // 깜빡이 불
  p.rect(6, 22, 18, 3, 'd'); // 이 빠진 입 (카드 넣는 곳)
  // 시전: 입에서 천공 카드를 뱉어 낸다
  p.stamp(7, 23, cast ? ['wwwwwwwwwwwwwwww', 'wkwwkwkwwkwwkwkw', 'wwkwwkwwkwkwwkww', 'lwwwwwwwwwwwwwwl'] : ['w.w.ww.w.ww.w.w.']);
  p.rect(1, 28, 28, 3, 'T');
  p.rect(1, 28, 28, 1, 'w');
  p.outline();
  return p.rows();
}

/** Y2K 버그: 99 에서 00 으로 넘어가다 미쳐 버린 탁상 달력 (보스) */
function y2k(cast = false): string[] {
  const p = new Pixels(24, 23);
  p.rect(2, 4, 20, 18, 'w');
  p.rect(2, 4, 20, 5, 'e');
  p.rect(2, 8, 20, 1, 'E');
  p.rect(2, 21, 20, 1, 'l');
  for (const x of [6, 17]) p.rect(x, 1, 2, 5, 'n'); // 고리
  p.stamp(5, 6, ['kk.........kk', '.kkk.....kkk.']); // 화난 눈썹
  // 00 (큰 숫자)
  const zero = ['.kkk.', 'k...k', 'k...k', 'k...k', '.kkk.'].map((r) => (cast ? r.replace(/k/g, 'e') : r));
  p.stamp(5, 11, zero);
  p.stamp(14, 11, zero);
  p.stamp(6, 12, ['e', 'e']); // 눈알
  p.stamp(15, 13, ['e', 'e']);
  p.stamp(7, 17, cast ? ['kkkkkkkkkk', 'kwewewewek', 'keewewewek', '.kkkkkkkk.'] : ['kkkkkkkkkk', 'k.k.kk.k.k']); // 이빨
  p.outline();
  return p.rows();
}

/* ───────────── 1.2.0 때리는 버그 셋 ───────────── */

/**
 * 스택 트레이스: 어긋나게 쌓인 호출 줄들. 맨 위의 붉은 줄(오류 문구)에 눈이 달렸고, 아래 줄들이 좌우로 밀린다.
 * slide: 줄이 밀리는 쪽 (두 장면을 번갈아 그리면 쌓인 줄이 흔들흔들한다)
 */
function stackTraceArt(slide: 0 | 1, cast = false): string[] {
  const p = new Pixels(14, 15);
  const frames: [x: number, y: number, fill: string, text: string][] = [
    [slide ? 0 : 2, 12, 'n', 'l.lll.l'],
    [slide ? 2 : 0, 9, 'l', 'B.mmm.mm'],
    [slide ? 0 : 2, 6, 'w', 'P.nnnn.n'],
  ];
  for (const [x, y, fill, text] of frames) p.rect(x, y, 12, 3, 'k').rect(x + 1, y, 10, 2, fill).stamp(x + 2, y + 1, [text]);
  // 맨 위의 오류 줄: 눈이 달렸다. 쏘려 할 때는 눈을 부릅뜨고 입을 벌린다
  p.rect(1, 0, 12, 7, 'k').rect(2, 1, 10, 5, 'e');
  if (cast) p.stamp(2, 1, ['kkeeeeeekk', 'yykkeekkyy', 'yykeeeekyy', 'eeeekkeeee', 'eeekWWkeee']);
  else p.stamp(2, 1, ['rrrrrreeee', 'ewkeeeekwe', 'ekkeeeekke', 'eeeeeeeeee', 'EEEkkkkEEE']);
  p.set(0, 14, slide ? 'k' : '.');
  return p.rows();
}

/** OOM: 메모리 막대. 초록 기판에 검은 칩, 아래에 금색 단자. 가까이 오면 둥글게 부풀다 터진다 (cast) */
function oomArt(puff: 0 | 1, cast = false): string[] {
  const p = new Pixels(18, 17);
  if (cast) {
    // 터지기 직전: 둥글게 부풀어 붉게 달아오르고, 칩의 막대가 끝까지 찼다
    p.ellipse(9, 7.5, 8, 6.6, 'E');
    p.ellipse(9, 7, 7, 5.6, 'e');
    p.ellipse(6.5, 4, 3, 1.4, 'r', 'e');
    for (const x of [3, 8, 13]) p.rect(x - 1, 9, 4, 4, 'k').rect(x, 9, 2, 3, 'y');
    p.stamp(4, 4, ['wwk....kww', 'wkk....kkw', 'www....www']);
    p.stamp(7, 6, ['.kk.', 'kwwk']);
  } else {
    // 불룩한 초록 기판. 숨 쉴 때마다 옆구리가 나왔다 들어간다
    p.rect(2, 3, 14, 10, 'G').rect(2, 3, 14, 1, 'g').rect(2, 12, 14, 1, 'Z');
    p.rect(puff ? 1 : 2, 5, puff ? 16 : 14, 6, 'G');
    if (puff) p.rect(3, 2, 12, 1, 'g');
    // 검은 칩 두 개가 눈이다: 붉은 막대가 차올라 있다
    for (const x of [3, 10]) {
      p.rect(x, 5, 5, 6, 'k');
      p.rect(x + 1, 6, 3, 2, 'w').rect(x === 3 ? 6 : 11, 6, 1, 2, 'k');
      p.rect(x + 1, puff ? 9 : 10, 3, puff ? 2 : 1, 'e');
    }
    p.rect(8, 9, 2, 2, 'k').set(8, 4, 'y').set(9, 4, 'y');
  }
  p.outline();
  // 금색 단자 (테두리 아래로 나온다)
  p.stamp(4, 14, ['YyYyYyYyYy', 'kykykykyky']);
  if (cast) p.stamp(1, 0, ['w..............w', '.w............w.']);
  return p.rows();
}

const FIVE = ['eeee', 'e...', 'eee.', '...e', 'eee.'];
const ZERO = ['.ee.', 'e..e', 'e..e', 'e..e', '.ee.'];
const THREE = ['eee.', '...e', '.ee.', '...e', 'eee.'];

/**
 * 전면 장애: 붉은 경보등을 머리에 인 거대한 상황판. 등 안에서 눈이 노려보고, 판에는 503 이 켜져 있고, 양옆의 확성기가 울린다.
 * spin: 경보등의 빛이 도는 쪽. cast: 등이 하얗게 달아오르고 입을 벌린다
 */
function outageArt(spin: 0 | 1, cast = false): string[] {
  const p = new Pixels(42, 42);
  // 확성기 (양옆)
  for (const [x, d] of [[0, 1], [41, -1]] as const) {
    for (let i = 0; i < 7; i++) p.rect(d > 0 ? x + i : x - i, 23 + Math.floor(i / 2), 1, 13 - Math.floor(i / 2) * 2, i < 2 ? 'l' : i < 5 ? 'n' : 'm');
    p.rect(d > 0 ? 0 : 41, 25, 1, 9, 'w');
  }
  // 경보등: 유리 돔
  p.ellipse(21, 16, 14.5, 15, 'E');
  p.ellipse(21, 15.4, 12.8, 13.4, 'e');
  p.ellipse(21, 14, 9.6, 9.6, cast ? 'o' : 'r', 'e');
  if (cast) p.ellipse(21, 14, 7.2, 7.4, 'y', 'o');
  p.rect(5, 23, 32, 10, '.');
  // 도는 빛 (돔의 한쪽이 밝다)
  const shine = spin ? 27.5 : 14.5;
  p.ellipse(shine, 7.5, 3.4, 2.6, 'w', cast ? 'eoyr' : 'er');
  p.ellipse(shine + (spin ? 3.4 : -3.4), 12, 1.3, 3, 'f', cast ? 'eoyr' : 'er');
  // 노려보는 눈
  const eye = cast ? 'W' : 'y';
  p.stamp(10, 11, ['kkk...............kkk', 'kkkkk...........kkkkk', '.kkkkkk.......kkkkkk.', `.k${eye}${eye}${eye}kk.......kk${eye}${eye}${eye}k.`, `.k${eye}${eye}ek.........ke${eye}${eye}k.`, `..k${eye}${eye}k.........k${eye}${eye}k..`, '...kk...........kk...']);
  // 이빨 (외칠 때는 크게 벌린다)
  if (cast) p.stamp(13, 18, ['kkkkkkkkkkkkkkkk', 'kwwkwwkwwkwwkwwk', 'kEwkEwkEwkEwkEwk', 'kEEEEEEEEEEEEEEk', 'kwEEwEEwEEwEEwEk']);
  else p.stamp(13, 20, ['kkkkkkkkkkkkkkkk', 'kwwkwwkwwkwwkwwk', '.kwkkwkkwkkwkkw.']);
  // 상황판
  p.rect(7, 23, 28, 12, 'd').rect(7, 23, 28, 1, 'n').rect(33, 24, 2, 11, 'm');
  p.rect(9, 25, 23, 8, 'x');
  const lit = (rows: string[]): string[] => (cast ? rows.map((r) => r.replace(/e/g, 'y')) : rows);
  p.stamp(12, 26, lit(FIVE)).stamp(18, 26, lit(ZERO)).stamp(24, 26, lit(THREE));
  p.stamp(10, 32, [spin ? 'e.e.e.e.e.e.e.e.e.e.e' : '.e.e.e.e.e.e.e.e.e.e.']);
  // 경고 줄무늬 받침
  p.rect(4, 36, 34, 5, 'k');
  for (let x = 4; x < 38; x++) for (let y = 37; y < 40; y++) if ((x + y + (spin ? 3 : 0)) % 6 < 3) p.set(x, y, 'y');
  p.rect(4, 35, 34, 1, 'n');
  p.outline();
  return p.rows();
}

export const ENEMY_ART: Record<EnemyId, string[]> = {
  bug: BUG,
  bug_red: recolor(BUG, { r: 'e', R: 'E' }),
  null_ptr: NULL_PTR,
  off_by_one: OFF_BY_ONE,
  typo: TYPO,
  merge_conflict: MERGE_CONFLICT,
  merge_hell: mergeHell(),
  mem_leak: [
    '.....kk.....',
    '....kbbk....',
    '...kbbbbk...',
    '..kbwbbbbk..',
    '.kbwbbbbbbk.',
    'kbbbbbbbbbbk',
    'kbbkbbbbkbbk',
    'kbbkbbbbkbbk',
    'kBbbbkkbbbBk',
    '.kBBbbbbBBk.',
    '..kkkkkkkk..',
  ],
  tech_debt: techDebt(),
  flaky_test: FLAKY_TEST,
  /** 버그 떼: 날개가 흰 보라색 날벌레 (작고 빠르다. 떼로 화면을 가로지른다) */
  bug_swarm: ['.ll..ll.', 'lwlkklwl', '.lkppkl.', '.kpeepk.', '.kppppk.', 'k.kPPk.k', '...kk...'],
  boss_bug: bossBug(),
  legacy_code: [
    '..kkkkkkkkkkkkkkkkkk..',
    '.kttttttttttttttttttk.',
    'kttkkkkkkkkkkkkkkkkttk',
    'kttkGGGGGGGGGGGGGGkttk',
    'kttkGgggGGGGGGgggGkttk',
    'kttkGGGggGGGGggGGGkttk',
    'kttkGGkkkGGGGkkkGGkttk',
    'kttkGGkgkGGGGkgkGGkttk',
    'kttkGGGGGGGGGGGGGGkttk',
    'kttkGGGkkkkkkkkGGGkttk',
    'kttkGGkGGGGGGGGkGGkttk',
    'kttkGGGGGGGGGGGGGGkttk',
    'kttkkkkkkkkkkkkkkkkttk',
    'kTtttttttttttttrttyTTk',
    '.kTTTTTTTTTTTTTTTTTTk.',
    '..kkkkkkttttttkkkkkk..',
    '....kkkkTTTTTTkkkk....',
    '...kttttttttttttttk...',
    '...kkkkkkkkkkkkkkkk...',
  ],
  spaghetti: spaghetti(),
  god_class: godClass(),
  monolith: monolith(),
  monday: monday(),
  dead_code: DEAD_CODE,
  goto: GOTO,
  commented_out: COMMENTED_OUT,
  magic_number: magicNumber(),
  deprecated: deprecated(),
  cobol: cobol(),
  todo_swarm: TODO_SWARM,
  mainframe: mainframe(),
  y2k: y2k(),
  stack_trace: stackTraceArt(0),
  oom: oomArt(0),
  outage: outageArt(0),
};

/**
 * 웅크리기: 그림 아래쪽에서 바로 위 줄과 가장 비슷한 줄 하나를 빼고, 위에 빈 줄을 붙인다 (크기는 그대로).
 * 손으로 두 번째 장면을 그리지 않은 적은 이것으로 숨 쉬듯 들썩인다 (1.0.0)
 */
export function squash(rows: readonly string[]): string[] {
  const h = rows.length;
  const w = rows[0]!.length;
  let best = -1;
  let bestDiff = Infinity;
  for (let y = Math.max(1, Math.ceil(h * 0.5)); y < Math.max(2, Math.floor(h * 0.85)); y++) {
    let diff = 0;
    for (let x = 0; x < w; x++) if (rows[y]![x] !== rows[y - 1]![x]) diff++;
    if (diff < bestDiff) {
      bestDiff = diff;
      best = y;
    }
  }
  return ['.'.repeat(w), ...rows.slice(0, best), ...rows.slice(best + 1)];
}

/** 적의 두 번째 장면 (1.0.0). 첫 장면(ENEMY_ART)과 크기가 같다. 손으로 그린 것 말고는 squash() 로 만든다 */
const HAND_ALT: Partial<Record<EnemyId, string[]>> = {
  bug: BUG_ALT,
  bug_red: recolor(BUG_ALT, { r: 'e', R: 'E' }),
  null_ptr: NULL_PTR_ALT,
  merge_conflict: MERGE_CONFLICT_ALT,
  merge_hell: mergeHell(MERGE_CONFLICT_ALT),
  typo: [...TYPO.slice(0, -3), '.e...e...e', 'e.e.e.e.e.', '...e...e..'],
  magic_number: magicNumber(1),
  // 해골이 턱을 딱딱거린다
  dead_code: [...DEAD_CODE.slice(0, 9), '.kkkkkkkkkk.', '.kmmkmmkmmk.', '..kk.kk.kk..'],
  // 아래 자락이 번갈아 흔들린다
  commented_out: [...COMMENTED_OUT.slice(0, 9), 'klkllkllk.', '.kk.kk.kk.'],
  bug_swarm: ['........', '.l.kk.l.', 'lwkppkwl', 'lkpeepkl', '.kppppk.', 'k.kPPk.k', '...kk...'],
  todo_swarm: ['........', '.lkkkkl.', 'lwyyyywl', '.kyekyk.', '.kyyyyk.', '.kYYYYk.', '..kkkk..'],
  stack_trace: stackTraceArt(1),
  oom: oomArt(1),
  outage: outageArt(1),
};
export const ENEMY_ALT: Record<EnemyId, string[]> = Object.fromEntries(
  (Object.keys(ENEMY_ART) as EnemyId[]).map((id) => [id, HAND_ALT[id] ?? squash(ENEMY_ART[id])]),
) as Record<EnemyId, string[]>;

/**
 * 공격을 준비하는 장면 (1.2.0). 예고가 떠 있는 동안 이 그림으로 바뀐다: 떼 속에서도 누가 때리는지 보이게 모두 붉게 달아오른다.
 * 크기는 첫 장면(ENEMY_ART)과 같다. 예고하고 때리는 적은 모두 있어야 한다 (art.test.ts)
 */
export const ENEMY_CAST: Partial<Record<EnemyId, string[]>> = {
  boss_bug: bossBug(true),
  god_class: godClass(true),
  monolith: monolith(true),
  // 화면이 붉게 바뀌고 눈이 노랗게 켜진다
  legacy_code: recolor(ENEMY_ART.legacy_code, { G: 'E', g: 'y', r: 'e' }),
  spaghetti: spaghetti(true),
  mainframe: mainframe(true),
  y2k: y2k(true),
  goto: recolor(GOTO, { y: 'o', Y: 'e' }),
  stack_trace: stackTraceArt(0, true),
  oom: oomArt(1, true),
  outage: outageArt(0, true),
};

/* ───────────── 투사체 · 소환물 ───────────── */

export const SHOT_ART: Record<ShotKind, string[]> = {
  log: ['.kkkkk.', 'kwwwwlk', 'kwnnnlk', 'kwwwwlk', 'kwyyylk', '.kkkkk.'],
  regex: ['k..k..k', '.kpkpk.', '..kpk..', 'kpppppk', '..kpk..', '.kpkpk.', 'k..k..k'],
  ai: ['...k...', '..kck..', '.kcwck.', 'kcwwwck', '.kcwck.', '..kck..', '...k...'],
  /** 벽돌책: 빨간 표지에 제목 띠, 아래는 두꺼운 책장 */
  book: ['.kkkkkkkk.', 'kRRRRRRRRk', 'kRyyyyyyRk', 'kRRRRRRRRk', 'kwlwlwlwlk', 'kwwwwwwwwk', '.kkkkkkkk.'],
  /** 롤백: 되돌리기 화살표 (↩) */
  rollback: ['..k......', '.kgkkkk..', 'kggggggk.', '.kgkkkggk', '..k...kgk', '..kkkkggk', '..kggggk.', '..kkkkk..'],
  /** 핑퐁: 주황 탁구공 */
  ping: ['..kkk..', '.kwook.', 'kwooook', 'kooooFk', 'koooFFk', '.kFFFk.', '..kkk..'],
  /** 브로드캐스트·멀티캐스트: 작은 편지 봉투 (패킷) */
  packet: ['kkkkkkkkk', 'kwkwwwkbk', 'kwwkwkwwk', 'kwwwkwwwk', 'kwwwwwwwk', 'kVVVVVVVk', 'kkkkkkkkk'],
  /** 멀티스레드: 실을 끌고 가는 분홍 바늘 머리 (실은 render.ts 가 날아온 쪽으로 그린다) */
  bomb: ['.kkkk.', 'kWfffk', 'kffffk', 'kfffek', 'kffeek', '.kkkk.'],
  /** 카나리아: 날개를 편 노란 새 (오른쪽을 본다. 왼쪽으로 날 때는 뒤집어 그린다) */
  canary: ['k.....k....', 'kYk..kYk...', '.kYkkYkkk..', '..kyyyykyk.', '..kyyyyyyok', '...kyyyyk..', '....kkkk...'],
  /** 야근 부엉이: 보라색 밤 부엉이 (앞을 본다) */
  owl: ['k.k..k.k', 'kPkkkkPk', 'kPPPPPPk', 'kyyPPyyk', 'kykPPkyk', 'kPPooPPk', 'kPppppPk', 'kPppppPk', '.kPPPPk.', '..kkkk..'],
  /** 키보드 고양이: 주황 고양이 얼굴 */
  cat: ['k......k', 'kok..kok', 'kookkook', 'kooooook', 'kgkoogkk', 'kooroook', '.kooook.', '..kkkk..'],
  /** 날아가는 커밋 (커밋 히스토리가 멈췄을 때): 가운데에 점이 있는 초록 커밋 (꼬리는 render.ts 가 그린다) */
  drill: ['..kkk..', '.kgggk.', 'kggkggk', 'kgkwkgk', 'kggkGGk', '.kGGGk.', '..kkk..'],
  /** 디버거의 중단점: 브라우저 개발자 도구의 파란 점 (붉은 구슬은 적의 탄뿐이다) */
  breakpoint: ['..kkk..', '.kbbbk.', 'kbwwbbk', 'kbwbbBk', 'kbbbBBk', '.kBBBk.', '..kkk..'],
  /** 웹소켓: 번개가 흐르는 하늘색 공 */
  socket: ['..kkk..', '.kccck.', 'kccYyck', 'kcYYcck', 'kccYYck', '.kcYck.', '..kkk..'],
  /**
   * 24시간 모니터링의 감시 새: 카나리아의 노란 날개를 크게 편 보라 부엉이, 머리에 빨간 녹화 불빛.
   * 카나리아(11px)·부엉이(8px)보다 확실히 크게 (17px). 좌우 대칭이라 뒤집어 그리지 않는다
   */
  watch: [
    'kk.....kek.....kk',
    'kYk....kkk....kYk',
    'kYYk..kPPPk..kYYk',
    'kYyYkkPPPPPkkYyYk',
    '.kYyYkwwPwwkYyYk.',
    '..kYYkwkPkwkYYk..',
    '...kkkPPoPPkkk...',
    '.....kPyyyPk.....',
    '.....kPyyyPk.....',
    '......kPPPk......',
    '.......kok.......',
  ],
};

/* ───────────── 그 밖의 것 ───────────── */

/**
 * 경험치 (커밋): 색 단계마다 파랑(2 이하) · 초록(9 이하) · 금빛(그 위). 1.2.0 부터 모양과 크기도 다르다:
 * 5칸 마름모, 7칸 육각, 9칸 별. 색을 가리기 어려운 사람도 값이 큰 것을 가려 줍는다.
 * 큰 것은 1.1.1 까지 빨강이었다: 붉은 것은 위험하다고 가르치는 게임에서 주워야 할 것이 가시처럼 보였다
 */
export const GEM_ART: [string[], string[], string[]] = [
  ['...k...', '..kbk..', '.kbwbk.', 'kbwbbbk', '.kbBBk.', '..kBk..', '...k...'],
  ['..kkkkk..', '.kgggggk.', 'kgwwggggk', 'kgwggggGk', 'kggggggGk', '.kgGGGGk.', '..kkkkk..'],
  ['.....k.....', '....kyk....', '....kyk....', '...kywyk...', '.kkywwyykk.', 'kyywwyyyyYk', '.kkyyyyYkk.', '...kyyYk...', '....kYk....', '....kYk....', '.....k.....'],
];

export const MISC_ART = {
  duck: ['..kkkk...', '.kyyyyk..', '.kykyyokk', '.kyyyyook', 'kkyyyykk.', 'kyyyyyyk.', 'kyYYYyyk.', '.kkkkkk..'],
  /** 코드 리뷰(1.1.0)의 오리: 러버덕보다 크고, 외알 안경을 썼다 */
  reviewer: [
    '...kkkkk...',
    '..kyyyyyk..',
    '.kyPPPyyk..',
    '.kPwwwPokk.',
    '.kPwkwPoook',
    '.kPwwwPokk.',
    'kkyPPPyyk..',
    'kyyyyPyyyk.',
    'kyYYyyPyyk.',
    'kyYYYYyyyk.',
    '.kYYYYYyk..',
    '..kkkkkk...',
  ],
  /** 방해 금지 모드(1.1.0)의 고리를 도는 초승달 */
  moon: ['..kkkk.', '.kyyk..', 'kyyk...', 'kyyk..k', 'kyyykyk', '.kyyyk.', '..kkk..'],
  grave: ['..kkkk..', '.kllllk.', 'klllkllk', 'kllkkklk', 'klllkllk', 'kllllllk', 'kZZZZZZk', 'kkkkkkkk'],
} satisfies Record<string, string[]>;

/** 회복 아이템: 야근 피자 한 조각 (적이 떨어뜨리는 것과 필드 아이템이 같은 그림) */
export const PIZZA = [
  'kkkkkkkkkkk',
  'kYYYYYYYYYk',
  'kyyyryyyyyk',
  '.kyyyyyryk.',
  '.kyryyyyyk.',
  '..kyyyryk..',
  '..kyyyyyk..',
  '...kyryk...',
  '...kyyyk...',
  '....kyk....',
  '.....k.....',
];

export const ITEM_ART: Record<FieldItemKind, string[]> = {
  heal: PIZZA,
  /** LGTM (승인 도장. 주우면 즉시 1레벨 업) */
  levelup: [
    '..kkkkkkk..',
    '.kgggggggk.',
    'kgggggggwgk',
    'kggggggwwgk',
    'kgwggggwggk',
    'kgwwggwwggk',
    'kggwwwwgggk',
    'kgggwwggggk',
    'kGgggggggGk',
    '.kGGGGGGGk.',
    '..kkkkkkk..',
  ],
  /** 백업 (디스켓. 가지고 있으면 쓰러져도 한 번 되살아난다) */
  revive: [
    'kkkkkkkkkk.',
    'kbbwwwwBbbk',
    'kbbwwwwBbbk',
    'kbbwwwwBbbk',
    'kbbbbbbbbbk',
    'kbbbbbbbbbk',
    'kbwwwwwwwbk',
    'kbwkkkkkwbk',
    'kbwwwwwwwbk',
    'kbwkkkkkwbk',
    'kkkkkkkkkkk',
  ],
  /** 보물상자 (보스가 떨어뜨린다): 금테를 두른 나무 상자와 자물쇠 */
  chest: [
    '..kkkkkkkkkk..',
    '.kqqqqqqqqqqk.',
    'kqqQqqqqqqQqqk',
    'kYYYYYkkYYYYYk',
    'kkkkkkyykkkkkk',
    'kqqqqkyYkqqqqk',
    'kqQqqkkkkqqQqk',
    'kqqqqqqqqqqqqk',
    'kqQqqqqqqqqQqk',
    'kYYYYYYYYYYYYk',
    '.kkkkkkkkkkkk.',
  ],
  /** 자석 (주우면 맵의 경험치가 모두 끌려온다): 빨간 말굽 자석, 두 끝은 은색 */
  magnet: [
    '..kkkkkkk..',
    '.keeeeeeek.',
    'kewweeeeeEk',
    'keeekkkeeEk',
    'keEk...keEk',
    'keEk...keEk',
    'keEk...keEk',
    'kkkk...kkkk',
    'kwlk...kwlk',
    'kllk...kllk',
    'kkkk...kkkk',
  ],
  /** 원인 (전면 장애와 싸우는 동안 놓이는 돋보기): 흰 테 안에 느낌표 */
  cause: [
    '..kkkkk....',
    '.kwwwwwk...',
    'kwuuFuuwk..',
    'kwuuFuuwk..',
    'kwuuFuuwk..',
    'kwuuuuuwk..',
    'kwuuFuuwk..',
    '.kwwwwwk...',
    '..kkkkkok..',
    '.......kok.',
    '........kk.',
  ],
};
