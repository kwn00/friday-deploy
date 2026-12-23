/**
 * 테마별 내용: 화면(CSS) 색, 바닥, 내리는 것(눈, 색종이 등), 캐릭터 그림, 타이틀 문구, 배경음악.
 * 어떤 테마를 언제 쓸지는 @friday-deploy/shared 의 THEME_SCHEDULE 이 날짜로 정한다 (packages/shared/src/theme.ts).
 *
 * 새 테마 추가하기 (봄, 할로윈 등):
 *   1. shared 의 THEME_IDS 에 이름을 넣는다
 *   2. 아래 THEMES 에 같은 이름으로 한 벌을 만든다 (DEFAULT 를 펼쳐 놓고 바꿀 것만 덮어쓰면 된다)
 *      음악을 바꾸려면 sounds.ts 에 곡을 적고 music 에 넣는다
 *   3. shared 의 THEME_SCHEDULE 에 쓸 기간을 적는다
 *   타입 검사와 themes.test.ts 가 빠진 값, 잘못된 그림을 알려 준다.
 *
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다). 화면에 입히는 것은 apply-theme.ts 가 한다.
 */
import type { FloorTexture, PropSet } from './floor';
import { GAME_TAGLINE, STAGE_TIME, THEME_IDS, type StageId, type ThemeId } from '@friday-deploy/shared';
import { CHARACTER_ART } from './art';
import type { CharacterId } from '@friday-deploy/shared';
import { CHRISTMAS_MUSIC, NEWYEAR_MUSIC, type MusicId, type Track } from './sounds';

/**
 * 화면(HUD, 메뉴)에 쓰는 색. 키 이름이 곧 CSS 변수 이름이다 (`bg` → `--bg`).
 * `-rgb` 로 끝나는 것은 투명도를 바꿔 가며 쓰는 색이라 `r, g, b` 숫자로 적는다 (`rgba(var(--shade-rgb), 0.8)`).
 * 기본 테마의 값은 style.css 의 :root 와 같아야 한다 (스크립트가 뜨기 전 첫 화면. 테스트가 확인한다).
 */
export interface UiColors {
  bg: string;
  'bg-2': string;
  panel: string;
  line: string;
  text: string;
  muted: string;
  green: string;
  red: string;
  yellow: string;
  blue: string;
  purple: string;
  orange: string;
  cyan: string;
  /** 경험치 막대 */
  xp: string;
  /** 순위표에서 내 기록 줄의 바탕 */
  mine: string;
  /** 버튼 바탕 */
  'btn-rgb': string;
  /** 화면을 덮는 어두운 막 */
  'shade-rgb': string;
  /** HUD 의 반투명 바탕 */
  'glass-rgb': string;
}
export type UiToken = keyof UiColors;

/** 화면 위로 내리는 것 (눈, 색종이, 꽃잎, 낙엽 등). 화면에만 그리고 게임에는 영향이 없다 */
export interface Weather {
  /** 화면 넓이 1만 논리 픽셀당 개수 */
  density: number;
  colors: readonly string[];
  /** 떨어지는 속도 (논리 픽셀/초) 범위 */
  speed: readonly [number, number];
  /** 좌우로 흔들리는 폭 (논리 픽셀) */
  sway: number;
  /** 뒷면 색 (colors 와 같은 순서). 있으면 네모난 점(눈) 대신 뒤집히며 떨어지는 종이 조각으로 그린다 (신년 색종이) */
  backs?: readonly string[];
}

/** 게임 바닥 (캔버스) */
export interface Floor {
  base: string;
  /** 바둑판 무늬의 어두운 칸 */
  tile: string;
  /** 칸 모서리 점 */
  dot: string;
  /** 칸 무늬 (1.0.0: 사무실은 카펫, 지하실은 돌벽돌. floor.ts) */
  texture: FloorTexture;
  /** 가끔 놓이는 소품 (floor.ts 의 FLOOR_PROPS) */
  props: PropSet;
  /** 바닥에 흩어진 글자의 색 두 가지 */
  glyphColors: readonly [string, string];
  glyphs: readonly string[];
}

export interface Theme {
  id: ThemeId;
  /** 사람이 읽는 이름 (나중에 관리자 화면에서 보여줄 것) */
  label: string;
  /** 타이틀 화면 제목 아래 문구: 언제의 배포인지와 이 게임의 목표 (GOAL). 처음 온 사람이 무엇을 하는 게임인지 아는 한 줄이다 */
  tagline: string;
  ui: UiColors;
  /** 게임 바닥 (캔버스). 스테이지에 따로 정한 바닥(STAGE_FLOORS)이 있으면 그것을 쓴다 */
  floor: Floor;
  weather: Weather | null;
  /**
   * 캐릭터 머리에 얹는 장식 (산타 모자, 양 뿔 등). 없으면 null. 캐릭터마다 그림이 달라서 (1.0.0) 그림 대신 장식만 정하고,
   * 얹는 것은 devFrames() 가 한다
   */
  hat: Hat | null;
  /** 바꿀 배경음악 (없는 것은 기본 곡. sounds.ts) */
  music: Partial<Record<MusicId, Track>>;
}

/** 문구의 뒤쪽: 어느 테마든 목표는 같다 */
const GOAL = `${STAGE_TIME / 60}분 버티면 퇴근`;

const DEFAULT: Theme = {
  id: 'default',
  label: '기본',
  tagline: `${GAME_TAGLINE}, ${GOAL}`,
  ui: {
    bg: '#1e1e2e',
    'bg-2': '#181825',
    panel: '#313244',
    line: '#11111b',
    text: '#cdd6f4',
    muted: '#9399b2',
    green: '#a6e3a1',
    red: '#f38ba8',
    yellow: '#f9e2af',
    blue: '#89b4fa',
    purple: '#cba6f7',
    orange: '#fab387',
    cyan: '#89dceb',
    xp: '#4c9a5a',
    mine: '#2b3a33',
    'btn-rgb': '69, 71, 90',
    'shade-rgb': '17, 17, 27',
    'glass-rgb': '24, 24, 37',
  },
  floor: {
    base: '#1e1e2e',
    tile: '#212133',
    dot: '#2a2a3d',
    texture: 'carpet',
    props: 'office',
    glyphColors: ['#3b3f5c', '#33354d'],
    glyphs: ['{ }', '</>', '//', ';', '=>', '0x', '[]', '&&', '()', '#!', '::', '!='],
  },
  weather: null,
  hat: null,
  music: {},
};

/**
 * 산타 모자: 머리 위로 세 줄 솟고 끝의 방울이 옆으로 늘어진다. 머리카락 자리(위 세 줄)도 모자가 덮는다.
 * 위로 늘어난 만큼 아래에 빈 줄을 붙여 그림의 가운데를 몸과 같은 자리에 둔다 (보이는 몸 = 맞는 몸. themes.test.ts 가 확인한다).
 */
const SANTA_HAT = [
  '.......kkk.kk.', //
  '......krrRkwwk',
  '.....krrrRRkk.',
  '....krrrrrRRk.',
  '...krrrrrrrRk.',
  '.kwwwwwwwwwwk.',
];
/** 모자가 머리카락 위로 솟는 줄 수 */
export const HAT_RISE = 3;

/** 머리 장식: rows 는 캐릭터 그림과 폭이 같고, 아래 (rows.length - rise) 줄이 머리 꼭대기를 덮는다 */
export interface Hat {
  rows: readonly string[];
  rise: number;
}

/**
 * 모자를 얹은 그림. 머리 꼭대기(그림의 첫 줄 중 빈 줄이 아닌 것)에 맞춰 얹는다 (걷다가 몸이 내려온 장면도 모자가 따라 내려온다).
 * 위로 솟는 rise 줄만큼 위와 아래에 빈 줄을 붙여 그림의 가운데를 몸과 같은 자리에 둔다 (보이는 몸 = 맞는 몸. themes.test.ts 가 확인한다).
 */
export function withHat(rows: readonly string[], hat: Hat): string[] {
  const blank = '.'.repeat(rows[0]!.length);
  const out = [...Array<string>(hat.rise).fill(blank), ...rows, ...Array<string>(hat.rise).fill(blank)].map((r) => Array.from(r));
  const top = rows.findIndex((r) => /[^.]/.test(r));
  // 머리 꼭대기가 새 그림의 top + rise 줄에 있으니, 모자는 그보다 rise 줄 위(top 줄)부터 그린다
  hat.rows.forEach((row, j) => Array.from(row).forEach((ch, i) => ch !== '.' && (out[top + j]![i] = ch)));
  return out.map((r) => r.join(''));
}

/** 테마를 입힌 캐릭터의 걷는 그림 4장 */
export function devFrames(theme: Theme, char: CharacterId): string[][] {
  const frames = CHARACTER_ART[char];
  return theme.hat ? frames.map((f) => withHat(f, theme.hat!)) : frames.map((f) => [...f]);
}

const CHRISTMAS: Theme = {
  ...DEFAULT,
  id: 'christmas',
  label: '크리스마스',
  tagline: `크리스마스 이브 배포, ${GOAL}`,
  ui: {
    ...DEFAULT.ui,
    bg: '#14232a',
    'bg-2': '#0f1b20',
    panel: '#1f3a35',
    line: '#081012',
    text: '#eef3ea',
    muted: '#a3b8ad',
    green: '#8fd694',
    red: '#f06b78',
    yellow: '#f7d774',
    blue: '#a3cdf2',
    purple: '#d6b8f2',
    orange: '#f5ab72',
    cyan: '#c4ecf7',
    xp: '#3f8f55',
    mine: '#2c4433',
    'btn-rgb': '46, 76, 68',
    'shade-rgb': '8, 16, 18',
    'glass-rgb': '15, 27, 32',
  },
  floor: {
    base: '#14232a',
    tile: '#172930',
    dot: '#24404a',
    texture: 'carpet',
    props: 'christmas',
    glyphColors: ['#2f4f5a', '#27434d'],
    glyphs: ['*', '+', '{*}', '.*.', 'Ho', '</>', '[]', '=>', '<3', '#!', '::', '()'],
  },
  weather: {
    density: 2.4,
    colors: ['#ffffff', '#dfeef5', '#c4ecf7'],
    speed: [10, 26],
    sway: 6,
  },
  hat: { rows: SANTA_HAT, rise: HAT_RISE },
  music: CHRISTMAS_MUSIC,
};

/**
 * 양 뿔 머리띠 (2027년은 양띠 해): 하얀 양털 띠에 돌돌 말린 뿔 둘. 가까운 쪽 뿔은 귀를 덮고 내려오고, 먼 쪽 뿔은 이마 끝에 조금 보인다.
 * 얼굴(눈·안경)과 몸 아래 절반은 가리지 않는다. 바닥이 어두워서 검은 갓은 묻히고, 밝은 양털과 뿔이 잘 보인다.
 */
const RAM_HORNS: Hat = {
  rows: [
    '....kkkkkk....',
    '.kkkwwlwwlkkk.',
    'kttttkwlwwktTk',
    'ktTkkklwwlkkTk',
    'ktkttkkkkkkTk.',
    'ktTkTk...kkk..',
    '.kTTk.........',
    '..kk..........',
  ],
  rise: 2,
};

/** 신년 (양력 새해와 설 연휴): 새벽 남색에 해돋이 주황과 금색 */
const NEWYEAR: Theme = {
  ...DEFAULT,
  id: 'newyear',
  label: '신년',
  tagline: `새해 첫 배포, ${GOAL}`,
  ui: {
    bg: '#141a3c',
    'bg-2': '#0d1230',
    panel: '#232a5c',
    line: '#070a1c',
    text: '#fff2dc',
    muted: '#d2c0b4',
    green: '#9fe08a',
    red: '#ff7a72',
    yellow: '#ffd25e',
    blue: '#9cc4ff',
    purple: '#dcb4ff',
    orange: '#ff9f5a',
    cyan: '#a5e6f2',
    xp: '#3f9468',
    mine: '#24483f',
    'btn-rgb': '96, 56, 74',
    'shade-rgb': '8, 10, 30',
    'glass-rgb': '14, 18, 46',
  },
  floor: {
    base: '#141a3c',
    tile: '#181f45',
    dot: '#2b3163',
    texture: 'carpet',
    props: 'newyear',
    glyphColors: ['#5a4a5c', '#3a4176'],
    glyphs: ['1/1', '++', '+1', 'new', '365', 'init', '</>', '[]', '=>', '#!', '::', '()'],
  },
  // 색종이: 금색이 대부분이고 빨강은 여섯 조각에 하나. 적(분홍 빨강)과 헷갈리지 않게 주황에 가까운 붉은색이고,
  // 게임 속 물건(금빛 경험치 등)과 달리 외곽선이 없고 작다. 눈보다 크게 보이니 수는 조금 적게
  weather: {
    density: 2,
    colors: ['#ffd25e', '#f0b23c', '#ffe9b0', '#ffd25e', '#f0b23c', '#d2532f'],
    backs: ['#d08f2c', '#b87824', '#e0b460', '#d08f2c', '#b87824', '#9c3a24'],
    speed: [14, 32],
    sway: 9,
  },
  hat: RAM_HORNS,
  music: NEWYEAR_MUSIC,
};

export const THEMES: Record<ThemeId, Theme> = {
  default: DEFAULT,
  christmas: CHRISTMAS,
  newyear: NEWYEAR,
};

/** 모든 테마 (THEME_IDS 순서) */
export const ALL_THEMES: readonly Theme[] = THEME_IDS.map((id) => THEMES[id]);

/**
 * 스테이지마다 다른 바닥 (0.8.0). 없는 스테이지는 테마의 바닥을 쓴다 (첫 스테이지는 테마 그대로: 크리스마스면 눈 덮인 사무실).
 * 테마의 내리는 것(눈 등)과 캐릭터 그림은 스테이지와 상관없이 테마를 따른다
 */
export const STAGE_FLOORS: Partial<Record<StageId, Floor>> = {
  // 레거시 지하실: 이끼 낀 어두운 초록 돌바닥에 옛날 코드 조각 (COBOL, 어셈블리, BASIC)
  basement: {
    base: '#121a15',
    tile: '#16211a',
    dot: '#243328',
    texture: 'stone',
    props: 'basement',
    glyphColors: ['#2f4d37', '#263e2d'],
    glyphs: ['GOTO', '/*', '*/', 'PIC 9', 'JMP', 'NOP', 'DIM', 'IF', 'END', '0x', 'REM', '$$'],
  },
};

/** 이 스테이지에서 쓸 바닥 */
export function floorOf(theme: Theme, stage: StageId): Floor {
  return STAGE_FLOORS[stage] ?? theme.floor;
}
