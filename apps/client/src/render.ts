import {
  DEFAULT_CHARACTER,
  DEFAULT_STAGE,
  isCharacter,
  type CharacterId,
  DT,
  ENEMIES,
  ENEMY_IDS,
  FIELD_ITEM_KINDS,
  FREEZE_BEAM_WIDTH,
  GRASS_CELL,
  GRASS_STAGES,
  GRASS_STAGE_SECONDS,
  HACKATHON_WIDTH,
  SHOT_KINDS,
  TICK_RATE,
  ZONE_KINDS,
  duckOffset,
  moveSpeedOf,
  weaponStats,
  type EnemyId,
  type FieldItemKind,
  type RosterPlayer,
  type Snapshot,
  type StageId,
  type ZoneKind,
} from '@friday-deploy/shared';
import type { Input } from './input';
import { DIGIT_ADVANCE, EVO_GLOW, bake, fromPixels, labelSprite, loadSprites, scaleSprites, textSprite, upscale, type Sprite, type SpriteSet } from './sprites';
import { Timeline, type Sample } from './timeline';
import { Predictor } from './predict';
import { SoundCues, insideAny, wipesBetween, type Cue } from './sound-cues';
import { THEMES, devFrames, floorOf, type Floor, type Theme } from './themes';
import { FLOOR_PROPS, FLOOR_TILE, TILE_VARIANTS, floorTilePixels } from './floor';
import { DEV_FRAMES } from './art';
import { cameraPx, computeView, toScreen } from './view';
import { evolvedLook } from './evolved-look';
import { EDGE_RANK, edgeWanted, hiddenAt, pickEdgeTargets, placeEdge, tagAbove, type Box, type EdgeTarget } from './edge';
import { FramePace } from './frame-pace';
import { HazardView, RED } from './hazard-draw';
import type { Mark, WorldLayer, WorldView } from './layers';
import { CHAIN_PARTICLES, DEPLOY_FLASH, chainDelay } from './scene-time';
import { DEFAULT_LOOK, type LookSettings } from './settings';
import { phaseOf } from './boss-text';
import { isLow } from './music-mood';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
  /** 한 변의 크기 (논리 픽셀) */
  size: number;
}

/** 걷는 그림 한 장을 보여 주는 시간 (4장이라 한 걸음 주기는 0.48초) */
const WALK_FRAME_MS = 120;
/** 적 그림 한 장면이 보이는 시간 (ms) */
const ENEMY_FRAME_MS = 260;
/** 피격 이펙트 길이(ms): 앞부분은 흰색으로 번쩍이고, 전체 동안 살짝 밀려났다 돌아온다 */
const HIT_MS = 150;
const HIT_FLASH_MS = 70;
/** 밀려나는 거리 (논리 픽셀). 화면 표현일 뿐이고 서버의 적 위치는 바뀌지 않는다 */
const HIT_RECOIL = 4;
const MAX_PARTICLES = 500;
/** 화면이 느릴 때의 파편 상한 (frame-pace.ts) */
const SLOW_PARTICLES = 150;
/** 맞을 때 눌렸다 펴지는 정도 (가로로 늘고 세로로 준다. 발밑은 그대로) */
const SQUASH_X = 0.2;
const SQUASH_Y = 0.16;
/** 맞힌 자리의 작은 별 (ms), 한꺼번에 보이는 최대 개수 */
const SPARK_MS = 120;
const MAX_SPARKS = 60;
/** 쓰러질 때 퍼지는 고리와 흰 잔상 (ms) */
const POP_MS = 260;
const BOSS_POP_MS = 600;
/** 보스가 쓰러지는 순간: 재생을 멈추는 시간(ms. timeline.ts), 그 뒤 그림이 조각조각 무너지는 시간(ms)과 가로세로 조각 수 */
const BOSS_HOLD_MS = 90;
const CRUMBLE_MS = 750;
const CRUMBLE_CELLS = 4;
/** 쓰러진 보스에게서 튀어나온 상자가 땅에 닿기까지 (ms) */
const CHEST_HOP_MS = 520;
/**
 * 보스의 번쩍임: 짧게(ms), 이 간격(ms)에 한 번, 원래 그림 위에 옅은 흰빛으로. 후반에는 무기가 쉬지 않고 맞는다:
 * 졸개처럼 번쩍이면 화면에서 가장 큰 그림이 하얀 덩어리로만 보여 얼굴과 시전하는 장면을 가린다
 */
const BOSS_FLASH_MS = 60;
const BOSS_FLASH_GAP = 450;
const BOSS_FLASH_ALPHA = 0.55;
/** 예고 공격이 떠 있는 동안 내 무기 영역과 피해 숫자를 이만큼 옅게 (바뀌는 데 걸리는 시간, 초) */
const ZONE_DIM = 0.35;
const NUM_DIM = 0.5;
const DIM_SECONDS = 0.12;
/**
 * 데미지 숫자: 떠오르며 흐려지는 시간(ms), 같은 적에게 잇따라 들어간 피해를 하나로 합치는 시간, 한꺼번에 보이는 최대 개수.
 * 많아지면 치명타가 아닌 오래된 것부터 지운다
 */
const NUM_MS = 650;
const CRIT_NUM_MS = 850;
const NUM_MERGE_MS = 180;
const MAX_NUMS = 80;
/** 이 거리(월드 단위) 안에 이 시간(ms) 안에 뜬 숫자가 있으면 새 숫자를 띄우지 않는다 (치명타는 예외) */
const NUM_CROWD = 12;
const NUM_CROWD_MS = 260;
/** 숫자가 떠오르는 높이 (논리 픽셀) */
const NUM_RISE = 14;
/** 내가 깎인 양이 머리 위에 떠 있는 시간(ms)과 떠오르는 높이 (논리 픽셀) */
const HURT_MS = 700;
const HURT_RISE = 6;
/** 내 머리 위 막대의 색: 남은 체력(%)이 이보다 많으면 */
const HP_COLOR = [
  [50, '#a6e3a1'],
  [30, '#f9e2af'],
  [0, '#f38ba8'],
] as const;
/** 위태로울 때 화면 가장자리에서 번지는 분홍빛: 폭(논리 픽셀), 가장 진한 곳, 한 번 숨 쉬는 시간(ms) */
const LOW_EDGE = 20;
const LOW_ALPHA = 0.65;
const LOW_BREATH = 1200;
/** 혼자 하는 판의 이름표가 사라지기 시작하는 때(판의 시간, 초)와 흐려지는 시간(초) */
const NAME_UNTIL = 4;
const NAME_FADE = 0.5;
/** 화면 흔들림: 내가 맞았을 때, 보스를 쓰러뜨렸을 때 (논리 픽셀, ms) */
const SHAKE_HURT: [number, number] = [2, 180];
const SHAKE_BOSS: [number, number] = [4, 420];
/** 진화한 투사체가 가끔 흘리는 반짝이 (초당 개수) */
const EVO_SPARKLE_RATE = 5;
/** 빠르게 날아가는 투사체에 잔상을 붙이는 속도 (월드 단위/틱). 도는 것·느린 것은 잔상 없이 */
const TRAIL_SPEED = 3;
/** 잔상을 그리지 않는 것: 꼬리를 따로 그리는 것, 주인 옆을 맴도는 것 */
const NO_TRAIL: ReadonlySet<string> = new Set(['drill', 'bomb', 'watch', 'book', 'canary', 'owl', 'cat']);

/** 데미지 숫자 하나 (월드 좌표에 머물며 떠오른다) */
interface DmgNum {
  id: number;
  x: number;
  y: number;
  val: number;
  crit: boolean;
  at: number;
}
/** 맞힌 자리의 별 / 쓰러진 자리의 고리와 잔상 (월드 좌표) */
interface Spark {
  x: number;
  y: number;
  at: number;
}
interface Pop {
  x: number;
  y: number;
  at: number;
  boss: boolean;
  ghost: Sprite;
}
/** 무너지는 보스: at 까지는 멈춘 그대로 서 있다가, 그 뒤 조각이 흩어진다 */
interface Crumble {
  x: number;
  y: number;
  at: number;
  sprite: Sprite;
  white: Sprite;
  cells: number;
}
/** 차례로 터질 버그 (purge): 장면에서는 이미 사라졌지만 at 까지 그 자리에 그린다 */
interface Doomed {
  id: number;
  type: EnemyId;
  x: number;
  y: number;
  at: number;
  /** 터질 때 내는 파편 수 */
  n: number;
}
/** 화면 위로 내리는 것(눈 등)의 최대 개수 (큰 화면에서도 이 이상 늘리지 않는다) */
const MAX_FLAKES = 160;
/** 이긴 순간의 종이 가루 (화면 넓이 1만 논리 픽셀당 개수) */
const PARTY_DENSITY = 9;

/** 내리는 것 하나 (화면 좌표, 논리 픽셀) */
interface Flake {
  x: number;
  y: number;
  /** 떨어지는 속도 (논리 픽셀/초) */
  v: number;
  /** 좌우 흔들림의 위상 */
  phase: number;
  size: number;
  color: string;
  /** 종이 조각의 뒷면 색. 없으면 네모난 점 (눈) */
  back?: string;
}

/** 필드 아이템의 색: [받침 빛 rgb, 주웠을 때의 반짝임 두 색] */
const ITEM_FX: Record<FieldItemKind, { glow: string; spark: [string, string] }> = {
  heal: { glow: '166,227,161', spark: ['#a6e3a1', '#eff1f5'] },
  levelup: { glow: '249,226,175', spark: ['#f9e2af', '#a6e3a1'] },
  revive: { glow: '137,220,235', spark: ['#89dceb', '#eff1f5'] },
  chest: { glow: '249,226,175', spark: ['#f9e2af', '#fab387'] },
  magnet: { glow: '230,69,83', spark: ['#e64553', '#bac2de'] },
  cause: { glow: '245,194,231', spark: ['#f5c2e7', '#eff1f5'] },
};

/** 화면 가장자리 표시의 테두리·화살표 색 (미니맵의 표시와 같은 색) */
const EDGE_COLOR: Record<FieldItemKind, string> = {
  heal: '#a6e3a1',
  levelup: '#f9e2af',
  revive: '#89dceb',
  chest: '#fab387',
  magnet: '#e64553',
  cause: '#f5c2e7',
};
/** 가장자리 표시: 상자 반쪽 크기, 화살표 길이, 화면 가운데(캐릭터)에서 떨어뜨릴 최소 거리 (논리 픽셀. 캐릭터와 닉네임을 덮지 않을 만큼) */
const EDGE_HALF = 9;
const EDGE_ARROW = 6;
const EDGE_MIN = 26;
/** 새로 놓인 아이템의 표시가 눈에 띄게 퍼지는 시간 (ms. 미니맵과 같다) */
const EDGE_NEW_MS = 4000;
/** 결전의 원인은 표시의 상자가 이만큼(논리 픽셀) 더 크다 (반쪽마다) */
const CAUSE_EXTRA = 4;
const CAUSE_LABEL = '원인';

interface EdgeItem extends EdgeTarget {
  /** 필드 아이템의 종류, 또는 다른 층이 더한 표시 (layers.ts 의 Mark) */
  what: FieldItemKind | Mark;
  fading: boolean;
  /** 상자 위에 적는 이름 */
  label?: string;
}

/** 경험치 색 단계(0 파랑, 1 초록, 2 금빛)의 반짝임 색 */
const GEM_COLOR = ['#89b4fa', '#a6e3a1', '#f9e2af'] as const;
/** 적 종류 번호 → 보스인지 (매 프레임 수백 마리를 보므로 미리 표로 만들어 둔다) */
const IS_BOSS: readonly boolean[] = ENEMY_IDS.map((id) => ENEMIES[id].boss === true);
const OUTAGE_NO = ENEMY_IDS.indexOf('outage');
/** 붉은 띠를 따라 몸이 함께 나가는 적 (hazard-draw.ts 의 dash). 다른 적의 띠는 바닥에 그어지는 것이라 몸은 서 있다 */
const DASHERS: ReadonlySet<EnemyId> = new Set<EnemyId>(['boss_bug', 'goto']);
/** 2단계 인증 방패 고리의 색: 방패 1개 파랑, 2개 초록, 3개 노랑 (뱀서 Laurel 과 같은 순서) */
const SHIELD_COLOR = ['#89b4fa', '#a6e3a1', '#f9e2af'] as const;
/** 보안 키의 방패 조각 수 (남은 방패만큼 켜진다)와 색 */
const KEY_SHIELDS = weaponStats('security_key', 1).amount;
const KEY_COLOR = '#cba6f7';

/** 잔디의 진하기 단계: [칠하는 색, 진하기, 위·왼쪽의 밝은 줄] (GitHub 의 잔디처럼 자랄수록 밝고 진하다) */
const GRASS_LOOK = [
  ['#2f6b3f', 0.5, '#3f8f55'],
  ['#3a9150', 0.55, '#5cb573'],
  ['#4fb564', 0.6, '#7fd68f'],
  ['#7ddc86', 0.65, '#c3f5c0'],
] as const;

/** 머리 위 닉네임 색: 나 / 동료 / 쓰러진 사람 */
const NAME_COLOR = { me: '#a6e3a1', mate: '#cdd6f4', down: '#7f849c' } as const;

/** 이번 프레임에 그릴 닉네임 하나 (캐릭터를 모두 그린 뒤에 한꺼번에 그린다) */
interface NameLabel {
  id: number;
  color: string;
  /** 가운데 x, 글자 아래쪽 y (기기 픽셀) */
  px: number;
  bottom: number;
  alpha: number;
}

/**
 * 화면에 남아 있는 공격 영역. 서버는 영역을 연결마다 한 번만, 남는 틱 수와 함께 보내므로(전송량을 아끼려고)
 * 여기서 기억해 두고 그 시간 동안 그린다. 보통은 생긴 틱의 스냅샷에 오고, 건너뛴 스냅샷이 있었거나 다시 붙은 연결이면
 * 다음 스냅샷에 그때 남은 시간으로 온다. 영역은 움직이지 않는다.
 */
interface LiveZone {
  id: number;
  kind: ZoneKind;
  x: number;
  y: number;
  size: number;
  aux: number;
  /** 보이기 시작하는 재생 틱 (그 스냅샷이 화면에 나오기 시작하는 때 = 직전 틱) */
  from: number;
  /** 사라지는 재생 틱 */
  to: number;
  /** 수명보다 일찍 없어질 때(날아간 커밋 발자국) 사라지는 재생 틱. 흐려지지 않고 그 순간 없어진다 */
  gone?: number;
  /** 진화한 무기가 만든 것 (색과 모양이 더 화려하다) */
  evo: boolean;
  /** 처음 보일 때 튀는 파편을 이미 냈는지 */
  burst?: boolean;
}

/** 기억해 두는 영역 수의 상한 (서버는 한 방에 최대 200개를 둔다. 화면이 멈춰 있는 동안 쌓이지 않게) */
const MAX_LIVE_ZONES = 400;
/** 캐릭터 아래(바닥)에 그리는 영역. 나머지는 적과 캐릭터 위에 그린다 */
const GROUND: ReadonlySet<ZoneKind> = new Set<ZoneKind>(['pool', 'trail', 'fire']);
/** 오래 남는 영역이 사라지기 전에 흐려지는 시간 (틱) */
const ZONE_FADE = 6;
/** 웅덩이가 처음에 퍼지는 시간 (틱) */
const POOL_GROW = 3;
/** 패킷 플러딩의 물결 뒤로 따라오는 옅은 고리의 간격 (월드 단위. 그림만이다) */
const WAVE_GAP = 24;

type Row = number[];
interface Index {
  e: Map<number, Row>;
  p: Map<number, Row>;
  s: Map<number, Row>;
  g: Map<number, Row>;
}

const TILE = FLOOR_TILE;

function hash(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return (h ^ (h >>> 16)) >>> 0;
}

const byId = (rows: Row[]): Map<number, Row> => new Map(rows.map((r) => [r[0]!, r]));

/** 영역을 그릴 때 필요한 이번 프레임의 값들 */
interface ZoneCtx {
  /** 지금 보이는 재생 틱 (소수) */
  t: number;
  now: number;
  /** 논리 픽셀 하나 = 기기 픽셀 S 개 */
  S: number;
  sx: (x: number) => number;
  sy: (y: number) => number;
  /** 화면 중심과 화면 반쪽 크기 (월드 단위) */
  cx: number;
  cy: number;
  viewW: number;
  viewH: number;
}

/** 영역이 화면에 걸칠 수 있는 가장 먼 거리 (월드 단위, 중심에서) */
function zoneReach(z: LiveZone): number {
  return z.kind === 'band' ? Math.max(z.size / 2, z.aux * 2) : z.size;
}

/**
 * 적응형 캔버스 렌더러.
 * 캔버스는 기기 픽셀 해상도, 스프라이트는 정수 배율로 미리 키워 둔 것을 쓴다. 픽셀은 또렷하게 유지되면서
 * 움직임은 기기 픽셀 단위로 부드럽다. 무엇을 언제 보여줄지는 Timeline(서버 틱 기준 재생 버퍼)이 정한다.
 */
export class Renderer {
  readonly timeline = new Timeline();
  /** 내 캐릭터를 입력대로 먼저 그린다 (화면 전용. predict.ts) */
  readonly predictor = new Predictor();
  /** 마지막으로 그린 장면 (미니맵 등 다른 UI 가 같은 시점을 쓰도록) */
  sample: Sample | null = null;
  /** 보이는 장면이 바뀔 때 생긴 소리 (맞음, 쓰러짐, 경험치 등). 화면의 반짝임과 같은 순간에 부른다 */
  onCue: ((cue: Cue) => void) | null = null;
  private cues = new SoundCues();
  /** 적의 예고 공격. 언제나 첫 번째 층이다 */
  private readonly hazards = new HazardView({
    cue: (id) => this.onCue?.({ id, n: 1 }),
    burst: (x, y, n, speed, colors) => {
      if (!this.calm) this.burst(x, y, n, speed, colors, 2, 0.18);
    },
  });
  /** 월드 위에 덧그리는 층들 (layers.ts). 등록한 차례대로 그린다 */
  private readonly layers: WorldLayer[] = [this.hazards];
  /** 설정: 흔들림·번쩍임·피해 숫자 (settings.ts) */
  private look: LookSettings = DEFAULT_LOOK;

  private ctx: CanvasRenderingContext2D;
  private base: SpriteSet;
  private spr!: SpriteSet;
  private glyphs: Sprite[][] = [];
  /** 바닥 칸 무늬 [바둑판 밝은/어두운][무늬 번호], 현재 배율로 키운 것 (1.0.0) */
  private tiles: Sprite[][] = [];
  /** 바닥 소품, 현재 배율로 키운 것 */
  private props: Sprite[] = [];
  /** 바닥 색·글자, 내리는 것, 캐릭터 그림 (themes.ts) */
  private theme: Theme = THEMES.default;
  /** 지금 판의 스테이지 (바닥만 달라진다). 서버가 사람 목록에 실어 준다 */
  private stage: StageId = DEFAULT_STAGE;
  /** 화면 위로 내리는 것 (눈 등). 화면 좌표(논리 픽셀) */
  private flakes: Flake[] = [];
  private nameSprites = new Map<string, Sprite>();
  private scale = 0;
  private pxW = 1;
  private pxH = 1;
  private index = new WeakMap<Snapshot, Index>();
  private shown: Snapshot | null = null;
  private particles: Particle[] = [];
  /** 적 id → 맞은 시각(ms). 피격 이펙트 진행 중인 적들 */
  private hits = new Map<number, number>();
  private calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private names = new Map<number, string>();
  /** 플레이어 id → 캐릭터 (사람 목록에서. 모르면 기본 캐릭터의 그림과 속도) */
  private chars = new Map<number, CharacterId>();
  private idleCam = 0;
  /** 관전 중일 때 유령이 바라보는 방향 (마지막으로 움직인 좌우) */
  private ghostFace: 'l' | 'r' = 'r';
  /** 화면에 남아 있는 공격 영역 (id → 영역). 삽입 순서 = 생긴 순서 */
  private zones = new Map<number, LiveZone>();
  /** 카나리아가 왼쪽으로 날고 있는지 (id → 왼쪽). 멈칫할 때 좌우가 떨리지 않게 마지막 방향을 기억한다 */
  private facingLeft = new Map<number, boolean>();
  /** 화면 가장자리 표시가 피해 갈 HUD 자리와 표시가 들어갈 영역 (CSS 픽셀. main.ts 가 가끔 잰다) */
  private hudBoxes: Box[] = [];
  private hudBrief: Box[] = [];
  private hudBounds: Box | null = null;
  /** 필드 아이템 id → 처음 본 시각(ms). 새로 놓인 것의 가장자리 표시를 잠깐 강조한다 */
  private edgeSeen = new Map<number, number>();
  /** 떠오르는 데미지 숫자, 맞힌 자리의 별, 쓰러진 자리의 고리 */
  private nums: DmgNum[] = [];
  private sparks: Spark[] = [];
  private pops: Pop[] = [];
  /** 화면 흔들림: 시작 시각(ms), 세기(논리 픽셀), 길이(ms) */
  private shakeAt = -Infinity;
  private shakeMag = 0;
  private shakeMs = 1;
  /** 무너지는 보스, 차례로 터질 버그, 튀어나오는 상자(id → 튀는 시각과 떠난 자리), 보스마다 마지막으로 번쩍인 시각 */
  private crumbles: Crumble[] = [];
  private doomed = new Map<number, Doomed>();
  private hops = new Map<number, { at: number; x: number; y: number }>();
  private flashed = new Map<number, number>();
  /** 화면 전체의 흰 번쩍임이 끝나는 시각과 길이 (ms) */
  private whiteUntil = -Infinity;
  private whiteMs = 1;
  /** 내 무기 효과의 진하기 (1 이면 그대로) */
  private dim = 1;
  private pace = new FramePace();
  /** 이긴 순간: 모두 뛰고 종이 가루가 내린다 (finale-scene.ts). over: 판이 끝난 장면이라 멈춘 무기와 화면 끝 화살표도 없다 */
  private party = false;
  private over = false;
  /** 내가 방금 깎인 양과 그 시각 */
  private hurt: { val: number; at: number } | null = null;
  /** 체력이 위태로운지(음악과 같은 기준), 그 빛이 켜진 정도 (0~1) */
  private low = false;
  private lowK = 0;
  private lowBaked: { key: string; edges: { art: Sprite; x: number; y: number }[] } = { key: '', edges: [] };
  /** 혼자 하는 판에서 내 이름표의 진하기 */
  private nameK = 1;

  constructor(
    private canvas: HTMLCanvasElement,
    private input: Input,
  ) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.base = loadSprites((c) => devFrames(this.theme, c));
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
    // 글꼴이 오기 전에 그린 이름표는 기기의 글꼴이다: 글꼴이 오면 다시 그린다
    document.fonts.addEventListener('loadingdone', () => this.nameSprites.clear());
  }

  /** 화면에 보이는 영역의 크기 (논리 픽셀 = 월드 단위) */
  get viewSize(): { w: number; h: number } {
    return { w: this.pxW / this.scale, h: this.pxH / this.scale };
  }

  resize(): void {
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const v = computeView(window.innerWidth, window.innerHeight, window.devicePixelRatio, fine);
    if (v.scale !== this.scale) {
      this.scale = v.scale;
      this.spr = scaleSprites(this.base, v.scale);
      const floor = this.floor;
      this.glyphs = floor.glyphColors.map((color) => floor.glyphs.map((g) => upscale(textSprite(g, color), v.scale)));
      this.tiles = [false, true].map((dark) =>
        Array.from({ length: TILE_VARIANTS }, (_, i) => upscale(fromPixels(floorTilePixels(floor, dark, i)), v.scale)),
      );
      this.props = FLOOR_PROPS[floor.props].map((rows) => upscale(bake(rows), v.scale));
      this.nameSprites.clear();
    }
    if (this.canvas.width !== v.pxW || this.canvas.height !== v.pxH) {
      this.pxW = this.canvas.width = v.pxW;
      this.pxH = this.canvas.height = v.pxH;
    }
    this.ctx.imageSmoothingEnabled = false;
  }

  /** 지금 바닥: 스테이지에 따로 정한 바닥이 있으면 그것, 없으면 테마의 바닥 */
  private get floor(): Floor {
    return floorOf(this.theme, this.stage);
  }

  /** 스테이지를 바꾼다: 바닥 글자를 다시 굽는다 (같은 스테이지면 아무것도 하지 않는다) */
  setStage(stage: StageId): void {
    if (stage === this.stage) return;
    this.stage = stage;
    this.scale = 0; // 다음 resize() 가 현재 배율로 모두 다시 굽는다
    this.resize();
  }

  /** 테마를 바꾼다: 캐릭터 그림과 바닥 글자를 다시 굽는다 (게임 중에 불러도 된다) */
  setTheme(theme: Theme): void {
    if (theme === this.theme) return;
    this.theme = theme;
    this.base = loadSprites((c) => devFrames(theme, c));
    this.flakes = [];
    this.scale = 0; // 다음 resize() 가 현재 배율로 모두 다시 키운다
    this.resize();
  }

  /**
   * 화면 가장자리 표시가 피해 갈 HUD 자리 (CSS 픽셀).
   * bounds: 표시가 들어갈 영역 (노치와 HUD 의 바깥 여백을 뺀 것), boxes: 가리면 안 되는 HUD 요소들,
   * brief: 잠깐 떴다 사라지는 보스 이름표와 띠(해결됨, 상자), 마지막 10초의 숫자. 비켜 가면 표시가 캐릭터 위까지 내려오므로, 그 자리의 표시를 잠깐 그리지 않는다
   */
  setHud(bounds: Box | null, boxes: Box[], brief: Box[]): void {
    this.hudBounds = bounds;
    this.hudBoxes = boxes;
    this.hudBrief = brief;
  }

  /** 적의 예고 공격이 화면에 떠 있는지 (첫 판 안내의 '붉은 자리' 줄이 본다: main.ts) */
  get danger(): boolean {
    return this.hazards.showing;
  }

  /** 월드의 1 이 화면에서 몇 CSS 픽셀인지 (장면이 캔버스 위에 표시를 겹칠 때) */
  get unitPx(): number {
    return (this.scale * window.innerWidth) / Math.max(1, this.pxW);
  }

  /** 파편을 이만큼까지 */
  private get maxParticles(): number {
    return this.pace.slow ? SLOW_PARTICLES : MAX_PARTICLES;
  }

  /** 덧그릴 층을 더한다 (main.ts 가 처음에 한 번) */
  addLayer(layer: WorldLayer): void {
    this.layers.push(layer);
  }

  /** 설정을 바꾼다 (바로 다음 프레임부터) */
  setLook(look: LookSettings): void {
    this.look = look;
  }

  /** 연결이 끊겼거나 화면을 떠난 사람(가만히 서 있다)은 이름 옆에 표시한다 */
  setRoster(players: RosterPlayer[]): void {
    this.names = new Map(players.map((p) => [p.id, p.away || p.idle ? `${p.name} 💤` : p.name]));
    // 서버에서 온 값이라도 모양을 확인하고 쓴다
    this.chars = new Map(players.map((p) => [p.id, isCharacter(p.char) ? p.char : DEFAULT_CHARACTER]));
  }

  private charOf(id: number): CharacterId {
    return this.chars.get(id) ?? DEFAULT_CHARACTER;
  }

  reset(): void {
    this.timeline.reset();
    this.predictor.reset();
    this.sample = null;
    this.shown = null;
    this.particles = [];
    this.hits.clear();
    this.zones.clear();
    this.facingLeft.clear();
    this.edgeSeen.clear();
    this.nums = [];
    this.sparks = [];
    this.pops = [];
    this.shakeAt = -Infinity;
    this.crumbles = [];
    this.doomed.clear();
    this.hops.clear();
    this.flashed.clear();
    this.whiteUntil = -Infinity;
    this.dim = 1;
    this.pace.reset();
    this.party = false;
    this.over = false;
    this.hurt = null;
    this.low = false;
    this.lowK = 0;
    this.nameK = 1;
    this.cues.reset();
    for (const l of this.layers) l.reset?.();
  }

  push(snap: Snapshot): void {
    const newest = this.timeline.newest;
    // 틱이 거꾸로 가면 새 판이다 (재생 버퍼도 처음부터 다시 쌓는다): 지난 판의 영역은 버린다
    if (newest && snap.tick < newest.tick) this.zones.clear();
    this.timeline.push(snap, performance.now());
    this.rememberZones(snap);
    for (const l of this.layers) l.push?.(snap);
  }

  /**
   * 새로 받은 공격 영역을 기억한다. 받은 순간이 아니라 재생 시간축(틱)에 맞춰 보이고 사라진다:
   * 그 스냅샷이 화면에 나오기 시작할 때(직전 틱을 지나면) 보이고, 남는 틱 수가 지나면 사라진다.
   * 같은 영역이 두 번 와도(서버가 바뀌거나 겹쳐 보내도) id 로 한 번만 넣는다.
   */
  private rememberZones(snap: Snapshot): void {
    for (const z of snap.z) {
      const kind = ZONE_KINDS[z[1]];
      if (!kind || this.zones.has(z[0])) continue;
      this.zones.set(z[0], { id: z[0], kind, x: z[2], y: z[3], size: z[4], aux: z[5], from: snap.tick - 1, to: snap.tick + z[6] + 1, evo: z[7] === 1 });
    }
    // 일찍 없어진 영역 (멈췄을 때 날아간 커밋 발자국): 이 스냅샷이 화면에 나오기 시작할 때 지운다 (날아가는 커밋이 그때 나타난다)
    for (const id of snap.zr) {
      const z = this.zones.get(id);
      if (z) z.gone = Math.min(z.gone ?? Infinity, snap.tick - 1);
    }
    // 화면이 그려지지 않는 동안(탭이 가려짐 등)에도 끝없이 쌓이지 않게: 재생 버퍼보다 오래된 것, 그래도 많으면 오래된 것부터 버린다
    if (this.zones.size > MAX_LIVE_ZONES) {
      for (const [id, z] of this.zones) if (z.to < snap.tick - 40) this.zones.delete(id);
      for (const id of this.zones.keys()) {
        if (this.zones.size <= MAX_LIVE_ZONES) break;
        this.zones.delete(id);
      }
    }
  }

  private indexOf(snap: Snapshot): Index {
    let ix = this.index.get(snap);
    if (!ix) {
      ix = { e: byId(snap.e), p: byId(snap.p), s: byId(snap.s), g: byId(snap.g) };
      this.index.set(snap, ix);
    }
    return ix;
  }

  private nameSprite(name: string, color: string): Sprite {
    const key = `${color} ${name}`;
    let s = this.nameSprites.get(key);
    if (!s) {
      if (this.nameSprites.size > 32) this.nameSprites.clear();
      s = labelSprite(name, color, this.scale);
      this.nameSprites.set(key, s);
    }
    return s;
  }

  /** 머리 위 닉네임: 가운데 정렬, bottom(기기 픽셀) 바로 위에 그린다 */
  private drawName(label: NameLabel): void {
    const name = this.names.get(label.id);
    if (!name) return;
    const ns = this.nameSprite(name, label.color);
    this.ctx.globalAlpha = label.alpha;
    this.ctx.drawImage(ns, label.px - (ns.width >> 1), label.bottom - ns.height);
    this.ctx.globalAlpha = 1;
  }

  private burst(x: number, y: number, n: number, speed: number, colors: [string, string], size = 2, life = 0.35): void {
    if (this.particles.length > this.maxParticles) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 20 + Math.random() * speed;
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: life + Math.random() * life, color: colors[i % 2]!, size });
    }
  }

  /** 데미지 숫자를 띄운다. 같은 적에게 방금 띄운 것이 있으면 거기에 더한다 (여러 무기가 한꺼번에 맞혀도 숫자가 쌓이지 않게) */
  private addNum(id: number, x: number, y: number, val: number, crit: boolean, now: number): void {
    if (this.look.numbers === 'off' || (this.look.numbers === 'crit' && !crit)) return;
    for (let i = this.nums.length - 1; i >= 0; i--) {
      const n = this.nums[i]!;
      if (now - n.at > NUM_MERGE_MS) break;
      if (n.id !== id) continue;
      n.val = Math.min(99999, n.val + val);
      n.crit ||= crit;
      n.x = x;
      n.y = y;
      return;
    }
    // 적이 몰려 있을 때 숫자가 벽처럼 쌓이지 않게: 바로 옆에 방금 뜬 숫자가 있으면 치명타가 아닌 것은 띄우지 않는다
    if (!crit) {
      for (let i = this.nums.length - 1; i >= 0; i--) {
        const n = this.nums[i]!;
        if (now - n.at > NUM_CROWD_MS) break;
        if (Math.abs(n.x - x) < NUM_CROWD && Math.abs(n.y - y) < NUM_CROWD) return;
      }
    }
    this.nums.push({ id, x, y, val, crit, at: now });
    if (this.nums.length > MAX_NUMS) {
      const plain = this.nums.findIndex((n) => !n.crit);
      this.nums.splice(plain >= 0 ? plain : 0, 1);
    }
  }

  /** 화면을 흔든다 (이미 더 세게 흔들리는 중이면 그대로). 동작 줄이기 설정에서는 흔들지 않는다 */
  shake([strength, ms]: [number, number], now: number): void {
    const mag = strength * this.look.shake;
    if (this.calm || mag === 0) return;
    const left = this.shakeMag * Math.max(0, 1 - (now - this.shakeAt) / this.shakeMs);
    if (left > mag) return;
    this.shakeAt = now;
    this.shakeMag = mag;
    this.shakeMs = ms;
  }

  /** 화면 전체를 잠깐 희게 (번쩍임을 끈 설정과 동작 줄이기에서는 하지 않는다) */
  whiteout(now: number, ms = DEPLOY_FLASH): void {
    if (this.calm || !this.look.flash) return;
    this.whiteUntil = now + ms;
    this.whiteMs = ms;
  }

  /** 이긴 순간의 잔치를 켜고 끈다: 모두 제자리에서 뛰고, 새해 테마의 종이 가루가 내리고, 떠 있던 예고 공격은 걷힌다 (동작 줄이기에서는 걷히기만 한다). over: 판이 끝난 장면이다 */
  celebrate(on: boolean, over = false): void {
    // 결과 창 뒤에서도 끝난 판 그대로 둔다 (새 판에서 푼다: reset)
    if (on && over) this.over = true;
    if (this.party === on) return;
    this.party = on;
    this.flakes = [];
    // 이긴 판의 마지막 장면에는 떠 있던 예고와 무기 영역이 그대로 남아 있다 (서버는 그 틱에 판을 끝냈다): 멈춘 폭발이 해를 가리지 않게 함께 걷는다
    if (on) this.hazards.reset();
    if (this.over) this.zones.clear();
  }

  /**
   * 장면에서 사라진(사라질) 버그들을 (cx, cy) 에서 가까운 것부터 차례로 터뜨린다. 파편은 모두 더해 CHAIN_PARTICLES 개까지.
   * 동작 줄이기에서는 한꺼번에 조용히 사라진다 (drawHitFx 의 고리만)
   */
  purge(rows: Snapshot['e'], cx: number, cy: number, now: number): void {
    const near = rows
      .map((e) => ({ e, d: Math.hypot(e[2] - cx, e[3] - cy) }))
      .filter(({ e, d }) => ENEMY_IDS[e[1]] !== undefined && d < 340)
      .sort((a, b) => a.d - b.d);
    // 가까운 것일수록 파편을 많이: 멀리 있는 것은 어차피 잘 안 보인다
    let left = this.calm ? 0 : CHAIN_PARTICLES;
    near.forEach(({ e, d }, i) => {
      const n = Math.min(left, Math.max(1, Math.ceil(left / Math.max(1, (near.length - i) * 0.6))), IS_BOSS[e[1]] ? 16 : 5);
      left -= n;
      this.doomed.set(e[0], { id: e[0], type: ENEMY_IDS[e[1]]!, x: e[2], y: e[3], at: now + (this.calm ? 0 : chainDelay(d)), n });
    });
  }

  /** 지금 흔들리는 만큼 (기기 픽셀, 논리 픽셀 단위로 끊어서 또렷하게) */
  private shakeOffset(now: number): [number, number] {
    const k = 1 - (now - this.shakeAt) / this.shakeMs;
    if (k <= 0 || this.calm) return [0, 0];
    const m = this.shakeMag * k * k;
    const S = this.scale;
    return [Math.round((Math.random() * 2 - 1) * m) * S, Math.round((Math.random() * 2 - 1) * m) * S];
  }

  /** 화면에 보이는 스냅샷이 바뀌는 순간, 사라진 것들에 이펙트를 붙인다 (보이는 시점과 이펙트 시점을 맞춘다) */
  private onShown(prev: Snapshot, next: Snapshot, now: number): void {
    // git clean 이 지운 자리: 거기서 사라진 경험치·아이템은 주운 것이 아니다 (반짝이거나 소리 내지 않는다. 지우기 고리가 대신 보인다).
    // 받는 대로 기억해 둔 영역에서 찾는다: 영역을 실은 스냅샷이 화면에 나오지 않고 지나가도 놓치지 않게
    const erased = insideAny(wipesBetween(this.zones.values(), prev.tick, next.tick));
    if (this.onCue) for (const cue of this.cues.diff(prev, next, erased)) this.onCue(cue);
    // 화면의 중심 (내 캐릭터 또는 관전 시점)
    const [vx, vy] = next.view;
    // 방금 맞은 적: 번쩍임 + 눌림 + 밀려남 + 작은 별 + 데미지 숫자. 월드가 멈춰 같은 틱이 다시 올 때는 되풀이하지 않는다.
    if (next.tick !== prev.tick) {
      for (const e of next.e) {
        if (!e[4]) continue;
        this.hits.set(e[0], now);
        if (e[6] > 0) this.addNum(e[0], e[2], e[3], e[6], e[7] === 1, now);
        if (!this.calm) {
          if (this.sparks.length < MAX_SPARKS) this.sparks.push({ x: e[2] + (Math.random() - 0.5) * 6, y: e[3] - 2 + (Math.random() - 0.5) * 6, at: now });
          this.burst(e[2], e[3], e[7] === 1 ? 5 : 2, 45, e[7] === 1 ? ['#f9e2af', '#fab387'] : ['#ffffff', '#f9e2af'], 1, 0.1);
        }
      }
      if (this.hits.size > 256) for (const [id, at] of this.hits) if (now - at > HIT_MS) this.hits.delete(id);
    }
    // 쓰러진 적: 서버가 보낸 쓰러진 목록(k)에 있는 것만 (화면 밖으로 나가서 빠진 것과 구분한다). 자리는 직전 장면에서
    const was = this.indexOf(prev).e;
    for (const [id, dmg, crit] of next.k) {
      const e = was.get(id);
      if (!e || Math.hypot(e[2]! - vx, e[3]! - vy) > 280) continue;
      const boss = IS_BOSS[e[1]!] === true;
      const kind = ENEMY_IDS[e[1]!];
      if (dmg > 0) this.addNum(id, e[2]!, e[3]!, dmg, crit === 1, now);
      if (boss && kind) {
        this.bossFell(kind, e[2]!, e[3]!, prev, next, now);
        continue;
      }
      this.burst(e[2]!, e[3]!, 7, 55, ['#fab387', '#f9e2af']);
      if (kind && this.pops.length < 40) this.pops.push({ x: e[2]!, y: e[3]!, at: now, boss: false, ghost: this.spr.enemyHit[kind] });
    }
    // 전면 장애가 쓰러지거나 단계가 바뀌면 둘레의 버그가 처치 없이 사라진다 (k 에 없다): 전면 장애에서 가까운 것부터 차례로 터진다
    const siren = prev.e.find((e) => e[1] === OUTAGE_NO);
    if (siren && next.tick !== prev.tick) {
      const pct = (s: Snapshot): number | undefined => s.b.find((b) => b[0] === siren[0])?.[1];
      const [had, has] = [pct(prev), pct(next)];
      if (has === undefined || (had !== undefined && phaseOf(has) > phaseOf(had))) {
        const killed = new Set(next.k.map((k) => k[0]));
        const left = this.indexOf(next).e;
        this.purge(prev.e.filter((e) => !IS_BOSS[e[1]] && !left.has(e[0]) && !killed.has(e[0]) && Math.hypot(e[2] - vx, e[3] - vy) < 280), siren[2], siren[3], now);
        if (has !== undefined) {
          this.pops.push({ x: siren[2], y: siren[3], at: now, boss: true, ghost: this.spr.enemyHit.outage });
          this.shake(SHAKE_BOSS, now);
        }
      }
    }
    // 내가 방금 맞았다: 화면이 짧게 흔들린다 (맞은 직후 무적 표시가 켜지는 순간)
    const mePrev = this.indexOf(prev).p.get(next.me.id);
    const meNext = this.indexOf(next).p.get(next.me.id);
    if (meNext?.[12] && mePrev && !mePrev[12]) this.shake(SHAKE_HURT, now);
    // 얼마나 깎였는지를 머리 위에: 눈은 왼쪽 위의 막대가 아니라 캐릭터에 있다 (방패가 막은 것은 깎이지 않았으므로 뜨지 않는다)
    const cut = prev.me.alive && next.me.alive && meNext?.[12] ? prev.me.hp - next.me.hp : 0;
    if (cut > 0 && this.look.numbers === 'all') this.hurt = { val: cut + (this.hurt && now - this.hurt.at < NUM_MERGE_MS ? this.hurt.val : 0), at: now };
    // 경험치가 플레이어에게 빨려 들어가 사라진 자리에 작은 반짝임 (시야 밖으로 나간 것은 제외: 닿을 만큼 가까웠던 것만)
    if (!this.calm) {
      const gems = this.indexOf(next).g;
      for (const g of prev.g) {
        if (gems.has(g[0]) || erased(g[1], g[2])) continue;
        if (next.p.some((p) => p[4] && Math.hypot(g[1] - p[1], g[2] - p[2]) < 40)) this.burst(g[1], g[2], 2, 30, [GEM_COLOR[g[3]] ?? GEM_COLOR[0], '#eff1f5'], 1, 0.12);
      }
    }
    // 필드 아이템: 누군가 주워서 사라진 자리에 반짝임 (수명이 다해 사라진 것, git clean 에 지워진 것은 조용히 없어진다)
    const items = new Set(next.i.map((it) => it[0]));
    for (const it of prev.i) {
      const kind = FIELD_ITEM_KINDS[it[1]];
      if (!kind || items.has(it[0]) || (kind !== 'chest' && erased(it[2], it[3])) || !next.p.some((p) => p[4] && Math.hypot(it[2] - p[1], it[3] - p[2]) < 110)) continue;
      // 보물상자는 크게 터진다
      const [n, speed] = kind === 'heal' ? [14, 40] : kind === 'chest' ? [44, 100] : [24, 70];
      this.burst(it[2], it[3], n, speed, ITEM_FX[kind].spark, kind === 'heal' ? 2 : 3);
    }
    // 방금 되살아난 사람: 주변으로 퍼지는 반짝임 (무적 표시가 켜지는 순간)
    const before = this.indexOf(prev).p;
    for (const p of next.p) {
      if (p[7] && !before.get(p[0])?.[7]) this.burst(p[1], p[2], this.calm ? 10 : 36, 130, ITEM_FX.revive.spark, 3, 0.3);
    }
    const heals = new Set(next.h.map((h) => h[0]));
    for (const h of prev.h) {
      // 시야 밖으로 나간 것이 아니라 누군가 먹어서 사라진 경우만
      if (!heals.has(h[0]) && !erased(h[1], h[2]) && next.p.some((p) => Math.hypot(h[1] - p[1], h[2] - p[2]) < 90)) this.burst(h[1], h[2], 14, 40, ['#a6e3a1', '#eff1f5']);
    }
  }

  /** 보스가 쓰러진 순간: 재생을 잠깐 세웠다가 그림이 조각조각 무너지고, 떨어뜨린 상자가 튀어나온다 (동작 줄이기에서는 고리와 흐려짐만) */
  private bossFell(kind: EnemyId, x: number, y: number, prev: Snapshot, next: Snapshot, now: number): void {
    const wait = !this.calm && this.timeline.hold(BOSS_HOLD_MS) ? BOSS_HOLD_MS : 0;
    const at = now + wait;
    const last = kind === 'outage';
    this.pops.push({ x, y, at, boss: true, ghost: this.spr.enemyHit[kind] });
    if (!this.calm) {
      this.crumbles.push({ x, y, at, sprite: this.spr.enemy[kind], white: this.spr.enemyHit[kind], cells: last ? 6 : CRUMBLE_CELLS });
      this.burst(x, y, last ? 70 : 40, last ? 130 : 90, ['#fab387', '#f9e2af'], 2, 0.4);
      if (last) this.whiteout(now + wait);
    }
    this.shake(last ? [6, 700] : SHAKE_BOSS, now);
    if (this.calm) return;
    // 이번에 새로 놓인 상자 가운데 보스가 있던 자리의 것
    const had = new Set(prev.i.map((it) => it[0]));
    for (const it of next.i) {
      if (FIELD_ITEM_KINDS[it[1]] === 'chest' && !had.has(it[0]) && Math.hypot(it[2] - x, it[3] - y) < 60) this.hops.set(it[0], { at, x, y });
    }
  }

  /** dt: 화면 효과에 쓰는 시간(초, 상한이 있다). real: 실제로 흐른 시간(초). 내 캐릭터 예측은 실제 시간을 따라간다 */
  draw(now: number, dt: number, real = dt): void {
    const { ctx, pxW, pxH } = this;
    const S = this.scale;
    this.pace.step(real * 1000);
    const sample = (this.sample = this.timeline.advance(dt * 1000));
    const hx = pxW >> 1;
    const hy = pxH >> 1;

    if (!sample) {
      this.idleCam += dt * 12;
      const iy = Math.sin(this.idleCam / 40) * 30;
      this.drawBackground(this.idleCam, iy);
      this.drawWeather(this.idleCam, iy, dt);
      return;
    }
    const { prev, curr, alpha } = sample;
    if (this.shown && this.shown !== curr) this.onShown(this.shown, curr, now);
    this.shown = curr;

    const was = this.indexOf(prev);
    const mix = (a: number | undefined, b: number): number => (a === undefined ? b : a + (b - a) * alpha);

    // 카메라 = 살아 있으면 내 캐릭터 위치, 관전 중이면 서버가 계산한 관전 시점.
    // 살아 있는 동안에는 보간된 과거 위치가 아니라, 서버의 가장 최근 위치에 아직 반영되지 않은 내 입력을 더한 자리를 쓴다
    // (누르자마자 움직인다). 다른 것들은 모두 서버가 보낸 대로 그린다.
    const newest = this.timeline.newest ?? curr;
    const mine = prev.me.alive && curr.me.alive && newest.me.alive;
    const base = mine ? { x: newest.view[0], y: newest.view[1], ack: newest.ack, ackTicks: newest.ackTicks, ackPhase: newest.ackPhase, speed: moveSpeedOf({ ...newest.me, char: this.charOf(newest.me.id) }) } : null;
    const [cx, cy] = this.predictor.place(base, mix(prev.view[0], curr.view[0]), mix(prev.view[1], curr.view[1]), real, newest.paused);
    /** 플레이어의 그릴 위치: 나는 예측한 자리, 다른 사람은 두 스냅샷 사이 */
    const spot = (p: Row, q: Row | undefined): [number, number] => (mine && p[0] === curr.me.id ? [cx, cy] : [mix(q?.[1], p[1]!), mix(q?.[2], p[2]!)]);
    // 흔들림은 카메라만 옮긴다 (바닥과 모든 것이 함께 움직인다)
    const [shx, shy] = this.shakeOffset(now);
    const camCx = cx + shx / S;
    const camCy = cy + shy / S;
    const camX = cameraPx(camCx, S);
    const camY = cameraPx(camCy, S);
    const sx = (x: number): number => toScreen(x, camX, hx, S);
    const sy = (y: number): number => toScreen(y, camY, hy, S);
    const blit = (s: Sprite, x: number, y: number): void => ctx.drawImage(s, sx(x) - (s.width >> 1), sy(y) - (s.height >> 1));

    this.drawBackground(camCx, camCy);

    // 화면에 보이는 월드 범위 (영역이 화면 밖이면 그리지 않는다)
    const viewW = pxW / S / 2;
    const viewH = pxH / S / 2;
    const zoneCtx: ZoneCtx = { t: sample.tick, now, S, sx, sy, cx, cy, viewW, viewH };
    const spotOf = (pid: number): [number, number] | null => {
      const p = this.indexOf(curr).p.get(pid);
      return p ? spot(p, was.p.get(pid)) : null;
    };
    const view: WorldView = { ctx, now, dt, tick: sample.tick, lead: this.predictor.leadSeconds, curr, newest, S, sx, sy, cx, cy, viewW, viewH, calm: this.calm, spotOf };
    // 예고 공격의 시계는 지금 그린 내 자리와 같은 때다 (hazard-clock.ts)
    this.hazards.sync({ predicting: mine && this.predictor.active, lead: view.lead, tick: sample.tick, newest: newest.tick, paused: newest.paused }, real, cx, cy, viewW, viewH);
    this.hazards.plain = this.pace.slow;
    const danger = this.hazards.showing;
    this.dim += ((danger ? ZONE_DIM : 1) - this.dim) * Math.min(1, dt / DIM_SECONDS);
    for (const l of this.layers) l.floor?.(view);
    // 바닥에 고이는 것들(핫픽스 웅덩이, 커밋 발자국)은 경험치·적·캐릭터 아래에
    this.drawZones(zoneCtx, true);
    for (const l of this.layers) l.ground?.(view);

    // 방화벽: 주인 둘레의 따뜻한 고리 (캐릭터 아래)
    for (const p of curr.p) {
      if (!p[4] || !p[10] || this.over) continue;
      const [ax, ay] = spot(p, was.p.get(p[0]));
      if (evolvedLook(p, p[0] === curr.me.id ? curr.me.up : null).aura) this.drawQuiet(sx(ax), sy(ay), p[10] * S, now);
      else this.drawAura(sx(ax), sy(ay), p[10] * S, now);
    }

    // 경험치: 끌려오는 동안 서버가 위치를 옮기므로 다른 것들처럼 두 스냅샷 사이를 보간한다. 색은 담긴 양의 단계 (파랑 < 초록 < 금빛)
    // 그림자는 바닥에 머물고 보석만 위아래로 떠다닌다
    for (const g of curr.g) {
      const q = was.g.get(g[0]);
      const gx = mix(q?.[1], g[1]);
      const gy = mix(q?.[2], g[2]);
      blit(this.spr.gemShadow, gx, gy + 4);
      blit(this.spr.gems[Math.min(2, Math.max(0, g[3]))]!, gx, gy + (this.calm ? 0 : Math.sin(now / 200 + g[0]) * 1.5));
    }

    // 필드 아이템 (화면 안에 들어온 것만 보인다. 멀리 있는 것은 화면 가장자리의 표시와 미니맵이 알려준다)
    for (const it of curr.i) {
      const kind = FIELD_ITEM_KINDS[it[1]];
      if (!kind) continue;
      // 곧 사라질 것은 깜빡인다 (동작 줄이기 설정에서는 흐리게만)
      if (it[4] && !this.calm && Math.floor(now / 160) % 2 === 0) continue;
      const hop = kind === 'chest' ? this.hops.get(it[0]) : undefined;
      if (hop) {
        if (now >= hop.at + CHEST_HOP_MS) {
          this.hops.delete(it[0]);
          this.burst(it[2], it[3], 14, 60, ITEM_FX.chest.spark, 2, 0.2);
        } else {
          // 쓰러진 보스에게서 튀어나온다: 높이 솟았다가 떨어지고, 작게 한 번 더 튄다
          const k = (now - hop.at) / CHEST_HOP_MS;
          if (k < 0) continue;
          const up = k < 0.7 ? Math.sin((k / 0.7) * Math.PI) * 34 : Math.sin(((k - 0.7) / 0.3) * Math.PI) * 7;
          const go = Math.min(1, k / 0.7);
          blit(this.spr.items.chest, hop.x + (it[2] - hop.x) * go, hop.y + (it[3] - hop.y) * go - up);
          continue;
        }
      }
      const bob = this.calm ? 0 : Math.sin(now / 260 + it[0]) * 2;
      const pulse = this.calm ? 0.35 : 0.3 + 0.2 * Math.sin(now / 180 + it[0]);
      // 원인은 모든 것 위에 따로 그린다 (drawCause). 쓰러져 있으면 다른 아이템처럼
      if (kind === 'cause' && curr.me.alive) continue;
      // 보물상자: 금빛이 번지고 빛줄기가 솟는다 (보스가 남긴 것. 사라지지 않으니 찾아가서 닿으면 열린다)
      if (kind === 'chest') this.drawChestGlow(sx(it[2]), sy(it[3]), S, now, it[0]);
      ctx.fillStyle = `rgba(${ITEM_FX[kind].glow},${pulse})`;
      ctx.fillRect(sx(it[2]) - 8 * S, sy(it[3]) + 6 * S, 16 * S, 2 * S);
      if (it[4] && this.calm) ctx.globalAlpha = 0.5;
      blit(this.spr.items[kind], it[2], it[3] + bob);
      ctx.globalAlpha = 1;
    }

    for (const h of curr.h) {
      const bob = Math.sin(now / 260 + h[0]) * 2;
      // 눈에 띄도록 은은하게 깜빡이는 받침
      ctx.fillStyle = `rgba(166,227,161,${0.25 + 0.2 * Math.sin(now / 180)})`;
      ctx.fillRect(sx(h[1]) - 7 * S, sy(h[2]) + 5 * S, 14 * S, 2 * S);
      blit(this.spr.heal, h[1], h[2] + bob);
    }

    /** 적 한 마리를 그릴 자리와 그림 (보간, 흔들림, 피격 번쩍임과 밀려남), 맞은 뒤 지난 시간, 그 위에 흰빛을 겹칠지 (보스) */
    const enemySpot = (e: Snapshot['e'][number], id: EnemyId): [number, number, Sprite, number, boolean] => {
      const p = was.e.get(e[0]);
      // 얼어 있으면 흔들리지도 않는다
      const frozen = e[5] === 1;
      const wob = id === 'null_ptr' && !frozen ? Math.sin(now / 250 + e[0]) * 2 : 0;
      let ex = mix(p?.[2], e[2]);
      let ey = mix(p?.[3], e[3]) + wob;
      const rush = DASHERS.has(id) ? this.hazards.dash(e[0], sample.tick) : null;
      if (rush) [ex, ey] = rush;
      // 두 장면을 번갈아 그린다 (적마다 박자를 조금씩 어긋나게). 얼어 있거나 움직임 줄이기면 멈춘다
      const step = !frozen && !this.calm && Math.floor((now + e[0] * 97) / ENEMY_FRAME_MS) % 2 === 1;
      let sprite = frozen ? this.spr.enemyFrozen[id] : step ? this.spr.enemyAlt[id] : this.spr.enemy[id];
      // 공격을 준비하는 적은 시전하는 장면으로 (art.ts 의 ENEMY_CAST). 끝으로 갈수록 떨린다
      const cast = frozen ? null : this.hazards.casting(e[0]);
      if (cast !== null) {
        sprite = this.spr.enemyCast[id] ?? sprite;
        if (!this.calm) ex += (Math.floor(now / 40) % 2 ? 1 : -1) * (0.4 + 0.8 * cast);
      }
      const hitAt = this.hits.get(e[0]);
      let age = HIT_MS;
      let glint = false;
      if (hitAt !== undefined) {
        age = now - hitAt;
        if (age >= HIT_MS) {
          this.hits.delete(e[0]);
        } else {
          // 예고 공격이 떠 있는 동안 졸개는 번쩍이지 않는다: 떼로 번쩍이면 화면이 하얘져 붉은 자리가 묻힌다. 보스는 0.45초에 한 번 옅게
          // (공격을 준비하는 동안에는 시전하는 장면이 보이게 번쩍이지 않는다)
          if (IS_BOSS[e[1]]) {
            glint = age < BOSS_FLASH_MS && this.look.flash && cast === null && this.bossFlash(e[0], hitAt, now);
            // 흰 그림은 첫 장면의 것이다: 겹치는 동안에는 그 장면으로
            if (glint) sprite = frozen ? sprite : this.spr.enemy[id];
          } else if (age < HIT_FLASH_MS && this.look.flash && cast === null && !danger) sprite = this.spr.enemyHit[id];
          if (!this.calm) {
            // 가장 가까운 플레이어의 반대쪽으로 튕겼다가 돌아온다 (공격은 모두 플레이어에게서 나온다)
            let ax = cx;
            let ay = cy;
            let best = Infinity;
            for (const q of curr.p) {
              const d = (q[1] - ex) ** 2 + (q[2] - ey) ** 2;
              if (q[4] && d < best) {
                best = d;
                ax = q[1];
                ay = q[2];
              }
            }
            const len = Math.hypot(ex - ax, ey - ay) || 1;
            const k = HIT_RECOIL * (1 - age / HIT_MS) ** 2;
            ex += ((ex - ax) / len) * k;
            ey += ((ey - ay) / len) * k;
          }
        }
      }
      return [ex, ey, sprite, age, glint];
    };
    /**
     * 적의 몸: 맞은 직후에는 발밑을 그대로 둔 채 납작하게 눌렸다가 펴진다 (동작 줄이기 설정에서는 번쩍임만).
     * amp 는 눌리는 정도 (보스는 덜 눌린다)
     */
    const drawBody = (sprite: Sprite, ex: number, ey: number, age: number, amp = 1): void => {
      if (age >= HIT_MS || this.calm) {
        blit(sprite, ex, ey);
        return;
      }
      const f = (1 - age / HIT_MS) * amp;
      const w = Math.round(sprite.width * (1 + SQUASH_X * f));
      const h = Math.round(sprite.height * (1 - SQUASH_Y * f));
      const bottom = sy(ey) - (sprite.height >> 1) + sprite.height;
      ctx.drawImage(sprite, sx(ex) - (w >> 1), bottom - h, w, h);
    };
    // 보스는 졸개 위에 그린다 (가려지지 않게). 그 밑에는 그림자와 보라 고리, 월요일 아침은 붉게 일렁이는 빛을 먼저 깐다
    const bosses: [EnemyId, number, number, Sprite, number, number, boolean][] = [];
    for (const e of curr.e) {
      const id = ENEMY_IDS[e[1]];
      if (!id || !IS_BOSS[e[1]]) continue;
      if (this.doomed.has(e[0])) continue;
      const [ex, ey, sprite, age, glint] = enemySpot(e, id);
      bosses.push([id, ex, ey, sprite, e[0], age, glint]);
      this.drawBossGround(id, sx(ex), sy(ey), sprite.height, ex, ey, now);
    }
    // 졸개: 그림자를 모두 먼저 깔고 몸을 그린다 (몰려 있을 때 옆 적의 그림자가 몸을 덮지 않게)
    const minions: [EnemyId, number, number, Sprite, number, number][] = [];
    for (const e of curr.e) {
      const id = ENEMY_IDS[e[1]];
      if (!id || IS_BOSS[e[1]]) continue;
      if (this.doomed.has(e[0])) continue;
      const [ex, ey, sprite, age] = enemySpot(e, id);
      minions.push([id, ex, ey, sprite, e[0], age]);
      const sh = this.spr.enemyShadow[id];
      ctx.drawImage(sh, sx(ex) - (sh.width >> 1), sy(ey) - (sprite.height >> 1) + sprite.height - Math.round(sh.height * 0.6));
    }
    for (const [id, ex, ey, sprite, eid, age] of minions) {
      // 깨지는 테스트: 가끔 흐려졌다 돌아온다 (됐다 안 됐다 하는 테스트)
      if (id === 'flaky_test' && !this.calm && hash(eid, Math.floor(now / 300)) % 6 === 0) ctx.globalAlpha = 0.35;
      const swell = id === 'oom' && !this.calm ? this.hazards.casting(eid) : null;
      if (swell !== null) {
        // OOM: 터질 때까지 메모리가 부푼다 (발밑은 그대로)
        const w = Math.round(sprite.width * (1 + 0.55 * swell));
        const h = Math.round(sprite.height * (1 + 0.55 * swell));
        ctx.drawImage(sprite, sx(ex) - (w >> 1), sy(ey) + (sprite.height >> 1) - h, w, h);
        continue;
      }
      drawBody(sprite, ex, ey, age);
      ctx.globalAlpha = 1;
    }
    for (const d of this.doomed.values()) this.drawDoomed(d, sx, sy, now);
    // 보스 머리 위 체력바: 서버가 보낸 남은 비율 (두 스냅샷 사이를 이어서 부드럽게 줄어든다)
    const hpNow = new Map(curr.b);
    const hpWas = new Map(prev.b);
    for (const [id, ex, ey, sprite, bid, age, glint] of bosses) {
      drawBody(sprite, ex, ey, age, 0.4);
      if (glint) {
        ctx.globalAlpha = BOSS_FLASH_ALPHA;
        drawBody(this.spr.enemyHit[id], ex, ey, age, 0.4);
        ctx.globalAlpha = 1;
      }
      const pct = hpNow.get(bid);
      if (this.hazards.casting(bid) !== null) this.drawAlarm(sx(ex), sy(ey) - (sprite.height >> 1) - 8 * S, now);
      if (pct !== undefined) this.drawBossHp(sx(ex), sy(ey) - (sprite.height >> 1), sprite.width, mix(hpWas.get(bid), pct) / 100);
    }

    this.drawHitFx(sx, sy, now);

    // 러버덕은 서버가 위치를 보내지 않는다. 보간된 주인 위치와 보간된 서버 시간으로 직접 계산하므로
    // 다른 것들과 같은 프레임률로 매끄럽게 돈다. (판정은 서버가 같은 식으로 한다)
    const duckTime = sample.tick * DT;

    // 혼자 하는 판에서 내 이름은 새 소식이 아니다: 시작할 때 잠깐 보이고, 캐릭터 위를 비워 준다 (머리 위 막대는 남는다)
    const alone = this.names.size === 1 && this.names.has(curr.me.id) && curr.time >= NAME_UNTIL;
    this.nameK = Math.max(0, Math.min(1, this.nameK + (alone ? -dt : dt) / NAME_FADE));

    // 닉네임은 캐릭터를 다 그린 뒤에 그린다 (가까이 붙어 있을 때 옆 사람 캐릭터에 이름이 가려지지 않게)
    const labels: NameLabel[] = [];
    /** 내 캐릭터의 그림과 자리: 붉은 테두리가 여럿 겹쳐도 내가 어디 있는지 보이게 그 위에 한 번 더 그린다 */
    let me: { body: Sprite; x: number; y: number; alpha: number; top: number } | null = null;
    for (const p of curr.p) {
      const q = was.p.get(p[0]);
      const [x, y] = spot(p, q);
      const px = sx(x);
      const py = sy(y);
      if (!p[4]) {
        blit(this.spr.grave, x, y);
        labels.push({ id: p[0], color: NAME_COLOR.down, px, bottom: py - 5 * S, alpha: 1 });
        continue;
      }
      // 내 캐릭터는 걷는 그림과 바라보는 쪽도 입력을 바로 따라간다
      const ahead = mine && p[0] === curr.me.id && this.predictor.active;
      const moving = ahead ? this.predictor.moving : q ? Math.abs(q[1]! - p[1]) + Math.abs(q[2]! - p[2]) > 0.2 : false;
      const face = (ahead && this.predictor.facing) || p[3];
      const frame = moving ? Math.floor(now / WALK_FRAME_MS) % DEV_FRAMES : 0;
      const shadow = this.spr.devShadow;
      ctx.drawImage(shadow, px - (shadow.width >> 1), py + 7 * S - (shadow.height >> 1));
      // 피해를 받지 않는 동안에는 깜빡인다: 되살아난 직후(p[7])는 느리게, 맞은 직후(p[12])는 빠르게.
      // 동작 줄이기 설정에서는 반투명으로만
      if (this.party) ctx.globalAlpha = 1;
      else if (p[7]) ctx.globalAlpha = this.calm ? 0.6 : Math.floor(now / 90) % 2 ? 0.35 : 0.9;
      else if (p[12]) ctx.globalAlpha = this.calm ? 0.6 : Math.floor(now / 50) % 2 ? 0.2 : 1;
      const body = this.spr.dev[this.charOf(p[0])][face < 0 ? 'l' : 'r'][frame]!;
      // 이긴 순간에는 모두 제자리에서 뛴다 (사람마다 박자를 어긋나게)
      const jump = this.party && !this.calm ? Math.abs(Math.sin(now / 170 + p[0])) * 7 : 0;
      blit(body, x, y - jump);
      const self = p[0] === curr.me.id;
      if (self) me = { body, x, y: y - jump, alpha: ctx.globalAlpha, top: sy(y) - (body.height >> 1) - 4 * S };
      ctx.globalAlpha = 1;
      // 2단계 인증: 남은 방패 수만큼 색이 바뀌는 고리 (1 파랑, 2 초록, 3 노랑). 보안 키는 조각난 고리 (남은 방패만큼 켜진다)
      const look = evolvedLook(p, p[0] === curr.me.id ? curr.me.up : null);
      if (p[11] > 0 && !this.over) {
        if (look.shield) this.drawKeyShield(px, py, S, p[11], now);
        else this.drawShield(px, py, S, p[11], now);
      }
      // 머리 위 체력바 / 이름
      // 그림 꼭대기에서 4픽셀 위 (테마의 모자처럼 그림이 위로 솟으면 그만큼 올라간다. 기본 그림은 12픽셀 위)
      const bx = px - 7 * S;
      const by = sy(y) - (body.height >> 1) - 4 * S;
      // 내 것은 조금 굵고, 남은 만큼에 따라 초록 → 노랑 → 분홍으로 바뀐다 (눈이 늘 여기에 있다)
      const tall = self ? 3 * S : 2 * S;
      ctx.fillStyle = '#11111b';
      ctx.fillRect(bx, by, 14 * S, tall);
      ctx.fillStyle = self ? (HP_COLOR.find(([over]) => p[5] > over)?.[1] ?? '#f38ba8') : '#89b4fa';
      ctx.fillRect(bx, by, Math.round((14 * S * p[5]) / 100), tall);
      const alpha = self ? this.nameK : 1;
      if (alpha > 0) labels.push({ id: p[0], color: self ? NAME_COLOR.me : NAME_COLOR.mate, px, bottom: by, alpha });
      // 러버덕은 잠깐씩 돌고 쉰다 (쉬는 동안 p[6] = 0). 반경·각속도는 서버가 판정에 쓰는 값 그대로 온다
      for (let i = 0; i < p[6] && !this.over; i++) {
        const [ox, oy] = duckOffset(duckTime, i, p[6], p[8], p[9] / 10);
        if (look.ducks) {
          // 코드 리뷰: 안경을 쓴 큰 오리가 빛을 두르고, 지나온 자리에 잔상을 남긴다 (진화한 투사체와 같은 표현)
          if (!this.calm) {
            const [tx, ty] = duckOffset(duckTime - 0.07, i, p[6], p[8], p[9] / 10);
            ctx.globalAlpha = 0.25;
            blit(this.spr.reviewer, x + tx, y + ty);
          }
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = this.calm ? 0.5 : 0.45 + 0.2 * Math.sin(now / 110 + i);
          blit(this.spr.reviewerGlow, x + ox, y + oy);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
        }
        blit(look.ducks ? this.spr.reviewer : this.spr.duck, x + ox, y + oy);
      }
    }

    // 끝난 판의 장면에는 날아가다 멈춘 것을 그리지 않는다 (celebrate)
    for (const s of this.over ? [] : curr.s) {
      const kind = SHOT_KINDS[s[1]];
      if (!kind) continue;
      const p = was.s.get(s[0]);
      let spr = this.spr.shots[kind];
      const x = mix(p?.[2], s[2]);
      const y = mix(p?.[3], s[3]);
      // 날아가는 커밋과 멀티스레드의 실, 감시 새: 날아온 쪽으로 꼬리를 그린다 (방향은 직전 위치에서)
      if ((kind === 'drill' || kind === 'bomb' || kind === 'watch') && p) this.drawTail(kind, sx(x), sy(y), s[2] - p[2]!, s[3] - p[3]!, S);
      if (kind === 'canary' && p) {
        // 나는 쪽을 바라본다 (좌우로 거의 안 움직일 때는 바라보던 쪽 그대로)
        const dx = s[2] - p[2]!;
        if (Math.abs(dx) > 0.05) this.facingLeft.set(s[0], dx < 0);
        if (this.facingLeft.get(s[0])) spr = this.spr.canaryL;
      }
      const evo = s[4] === 1;
      // 빠르게 날아가는 것: 지나온 자리에 옅은 잔상 두 개 (한 틱 동안 움직인 거리만큼 뒤에)
      if (p && !this.calm && !this.pace.slow && !NO_TRAIL.has(kind)) {
        const dx = s[2] - p[2]!;
        const dy = s[3] - p[3]!;
        if (dx * dx + dy * dy > TRAIL_SPEED * TRAIL_SPEED) {
          ctx.globalAlpha = 0.26;
          blit(spr, x - dx * 0.45, y - dy * 0.45);
          ctx.globalAlpha = 0.1;
          blit(spr, x - dx * 0.9, y - dy * 0.9);
          ctx.globalAlpha = 1;
        }
      }
      // 진화한 무기의 것: 뒤에서 무기 색 빛이 숨 쉬듯 일렁이고, 가끔 반짝이를 흘린다
      if (evo) {
        // 더해서 그린다: 어두운 바닥 위에서 빛처럼 밝아진다
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = this.calm ? 0.5 : 0.4 + 0.25 * Math.sin(now / 110 + s[0]);
        blit(this.spr.shotGlow[kind], x, y);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        if (!this.calm && !this.pace.slow && this.particles.length < this.maxParticles && Math.random() < dt * EVO_SPARKLE_RATE) {
          this.particles.push({ x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 6, vx: (Math.random() - 0.5) * 16, vy: -10 - Math.random() * 14, life: 0.3, color: Math.random() < 0.5 ? EVO_GLOW[kind] : '#ffffff', size: 1 });
        }
      }
      blit(spr, x, y);
    }
    if (this.facingLeft.size > 32) this.facingLeft.clear();

    // 베기·번개·폭발·광선·지우기는 적과 캐릭터 위에
    this.drawZones(zoneCtx, false);

    // 관전 중인 나: 시점 자리에 반투명한 유령으로 그린다 (내 화면에만 보인다. 다른 사람에게는 보내지 않는다)
    const tomb = spotOf(curr.me.id);
    // 막 쓰러져 시점이 아직 내 묘비 위에 있으면 그리지 않는다 (묘비와 겹쳐 뭉개진다)
    if (!curr.me.alive && !(tomb && Math.hypot(tomb[0] - cx, tomb[1] - cy) < 14)) {
      const drift = curr.view[0] - prev.view[0];
      if (Math.abs(drift) > 0.05) this.ghostFace = drift < 0 ? 'l' : 'r';
      const moving = Math.abs(drift) + Math.abs(curr.view[1] - prev.view[1]) > 0.2;
      ctx.globalAlpha = 0.45;
      blit(this.spr.dev[this.charOf(curr.me.id)][this.ghostFace][moving ? Math.floor(now / WALK_FRAME_MS) % DEV_FRAMES : 0]!, cx, cy + (this.calm ? 0 : Math.sin(now / 320) * 1.5));
      ctx.globalAlpha = 1;
    }

    for (const l of this.layers) l.over?.(view);

    // 내 이름을 맨 위에 (동료와 겹칠 때 내 이름이 읽히도록 마지막에 그린다)
    for (const label of labels) if (label.id !== curr.me.id) this.drawName(label);
    for (const label of labels) if (label.id === curr.me.id) this.drawName(label);

    if (this.particles.length > 0) {
      this.particles = this.particles.filter((p) => (p.life -= dt) > 0);
      for (const p of this.particles) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        ctx.fillStyle = p.color;
        ctx.fillRect(sx(p.x), sy(p.y), p.size * S, p.size * S);
      }
    }

    // 위태로운 빛은 예고 공격의 테두리(top) 아래에: 화면 끝의 붉은 자리를 가리지 않는다
    this.drawLow(curr, now, dt);
    this.drawNums(sx, sy, now);
    for (const l of this.layers) l.top?.(view);
    const self = me as { body: Sprite; x: number; y: number; alpha: number; top: number } | null;
    if (danger && self) {
      ctx.globalAlpha = self.alpha;
      blit(self.body, self.x, self.y);
      ctx.globalAlpha = 1;
    }
    if (self) this.drawHurt(sx(self.x), self.top, now);

    this.drawWeather(cx, cy, dt);
    const white = (this.whiteUntil - now) / this.whiteMs;
    if (white > 0 && white <= 1) {
      ctx.globalAlpha = 0.85 * white;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, pxW, pxH);
      ctx.globalAlpha = 1;
    }
    // 끝난 판에서는 주우러 갈 수 없다: 이긴 장면만 남긴다
    if (!this.over) this.drawEdgeItems(curr, sx, sy, now);
    this.drawStick();
  }

  /** 이 보스가 지금 하얗게 번쩍여도 되는지: 번쩍이기 시작한 것은 끝까지, 새로 맞은 것은 BOSS_FLASH_GAP 에 한 번 */
  private bossFlash(id: number, hitAt: number, now: number): boolean {
    const last = this.flashed.get(id);
    if (last !== undefined && last !== hitAt && now - last < BOSS_FLASH_GAP) return false;
    if (last !== hitAt) {
      if (this.flashed.size > 32) this.flashed.clear();
      this.flashed.set(id, hitAt);
    }
    return true;
  }

  /** 공격을 준비하는 보스의 머리 위 느낌표 (떼 속에서도 누가 때리는지 보이게) */
  private drawAlarm(X: number, bottom: number, now: number): void {
    const { ctx } = this;
    const S = this.scale;
    const y = bottom - 9 * S - (this.calm ? 0 : Math.floor(now / 120) % 2) * S;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(X - 2 * S, y - S, 4 * S, 11 * S);
    ctx.fillStyle = RED;
    ctx.fillRect(X - S, y, 2 * S, 5 * S);
    ctx.fillRect(X - S, y + 7 * S, 2 * S, 2 * S);
  }

  /** 차례로 터질 버그: 때가 될 때까지 그 자리에 서 있다가 터진다. 다 터진 것은 잠깐 더 기억한다 (이긴 장면에서는 마지막 스냅샷에 아직 있다) */
  private drawDoomed(d: Doomed, sx: (x: number) => number, sy: (y: number) => number, now: number): void {
    if (d.at === -1) return;
    if (now < d.at) {
      const s = this.spr.enemy[d.type];
      this.ctx.drawImage(s, sx(d.x) - (s.width >> 1), sy(d.y) - (s.height >> 1));
      return;
    }
    d.at = -1;
    this.pops.push({ x: d.x, y: d.y, at: now, boss: ENEMIES[d.type].boss === true, ghost: this.spr.enemyHit[d.type] });
    if (d.n > 0) this.burst(d.x, d.y, d.n, 80, ['#f9e2af', '#ffffff'], 2, 0.3);
    // 사라진 뒤의 장면에서는 더 기억할 것이 없다
    if (this.shown && !this.indexOf(this.shown).e.has(d.id)) this.doomed.delete(d.id);
  }

  /** 무너지는 보스: 멈춘 동안에는 하얗게 서 있다가, 조각이 위로 튀었다가 아래로 쏟아진다 */
  private drawCrumbles(sx: (x: number) => number, sy: (y: number) => number, now: number): void {
    if (this.crumbles.length === 0) return;
    const { ctx } = this;
    const S = this.scale;
    this.crumbles = this.crumbles.filter((c) => now - c.at < CRUMBLE_MS);
    for (const c of this.crumbles) {
      const left = sx(c.x) - (c.sprite.width >> 1);
      const top = sy(c.y) - (c.sprite.height >> 1);
      const t = (now - c.at) / 1000;
      if (t < 0) {
        ctx.drawImage(this.look.flash ? c.white : c.sprite, left, top);
        continue;
      }
      const k = (t * 1000) / CRUMBLE_MS;
      ctx.globalAlpha = k < 0.55 ? 1 : 1 - (k - 0.55) / 0.45;
      const w = Math.ceil(c.sprite.width / c.cells);
      const h = Math.ceil(c.sprite.height / c.cells);
      for (let j = 0; j < c.cells; j++) {
        for (let i = 0; i < c.cells; i++) {
          const r = hash(i + c.cells * j, c.cells);
          // 가운데에서 바깥으로, 위의 조각일수록 늦게 떨어진다
          const vx = ((i + 0.5) / c.cells - 0.5) * 95 + ((r & 31) - 15);
          const vy = -45 - ((r >>> 5) & 63) * 0.9;
          const late = Math.max(0, t - ((c.cells - 1 - j) / c.cells) * 0.08);
          const px = Math.round(left + i * w + vx * late * S);
          const py = Math.round(top + j * h + (vy * late + 260 * late * late) * S);
          const cw = Math.min(w, c.sprite.width - i * w);
          const ch = Math.min(h, c.sprite.height - j * h);
          if (cw > 0 && ch > 0) ctx.drawImage(c.sprite, i * w, j * h, cw, ch, px, py, cw, ch);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  /**
   * 맞힌 자리의 작은 별, 쓰러진 자리에서 퍼지는 고리와 흰 잔상.
   * 동작 줄이기 설정에서는 별이 없고, 고리는 커지지 않은 채 흐려지기만 하고, 잔상은 커지지 않는다
   */
  private drawHitFx(sx: (x: number) => number, sy: (y: number) => number, now: number): void {
    const { ctx } = this;
    const S = this.scale;
    if (this.sparks.length > 0) {
      this.sparks = this.sparks.filter((p) => now - p.at < SPARK_MS);
      for (const p of this.sparks) {
        const sp = this.spr.spark[now - p.at < SPARK_MS / 2 ? 0 : 1];
        ctx.drawImage(sp, sx(p.x) - (sp.width >> 1), sy(p.y) - (sp.height >> 1));
      }
    }
    this.drawCrumbles(sx, sy, now);
    if (this.pops.length === 0) return;
    this.pops = this.pops.filter((p) => now - p.at < (p.boss ? BOSS_POP_MS : POP_MS));
    for (const p of this.pops) {
      if (now < p.at) continue; // 보스가 멈춰 있는 동안에는 아직 퍼지지 않는다
      const k = (now - p.at) / (p.boss ? BOSS_POP_MS : POP_MS);
      const ease = 1 - (1 - k) * (1 - k);
      const X = sx(p.x);
      const Y = sy(p.y);
      // 흰 실루엣: 처음 잠깐 부풀며 번쩍이고 사라진다 (오래 남기면 회색 얼룩처럼 보인다)
      // 번쩍임을 끄면 그리지 않는다 (떼로 사라질 때 수백 개가 한꺼번에 뜬다. 고리는 남는다)
      if (k < 0.3 && this.look.flash) {
        const grow = this.calm ? 1 : 1 + 0.4 * (k / 0.3);
        const w = Math.round(p.ghost.width * grow);
        const h = Math.round(p.ghost.height * grow);
        // 떼로 쓰러지면 이 흰 모양도 붉은 자리를 덮는다: 예고 공격이 떠 있는 동안에는 무기 영역처럼 옅게
        ctx.globalAlpha = (1 - k / 0.3) * (p.boss ? 1 : this.dim);
        ctx.drawImage(p.ghost, X - (w >> 1), Y - (h >> 1), w, h);
      }
      // 고리
      const r = (p.boss ? 14 + (this.calm ? 20 : 46 * ease) : 5 + (this.calm ? 6 : 12 * ease)) * S;
      ctx.globalAlpha = (p.boss ? 0.9 : 0.75) * (1 - k);
      ctx.strokeStyle = p.boss ? '#fab387' : '#f9e2af';
      ctx.lineWidth = (p.boss ? 3 : 1) * S;
      this.circle(X, Y, r);
      ctx.stroke();
      if (p.boss) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = S;
        this.circle(X, Y, r * 0.7);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  /**
   * 데미지 숫자: 맞은 자리 위에서 떠오르며 흐려진다. 치명타는 노랗고 크며, 처음에 살짝 튀어 오른다.
   * 동작 줄이기 설정에서는 떠오르지 않고 제자리에서 흐려진다
   */
  private drawNums(sx: (x: number) => number, sy: (y: number) => number, now: number): void {
    if (this.nums.length === 0) return;
    const { ctx } = this;
    this.nums = this.nums.filter((n) => now - n.at < (n.crit ? CRIT_NUM_MS : NUM_MS));
    // 예고 공격이 떠 있는 동안 0.5배로 (무기 영역과 같은 빠르기로 옅어진다)
    const dim = 1 - ((1 - this.dim) / (1 - ZONE_DIM)) * (1 - NUM_DIM);
    for (const n of this.nums) {
      const life = n.crit ? CRIT_NUM_MS : NUM_MS;
      const k = (now - n.at) / life;
      const glyphs = n.crit ? this.spr.critDigits : this.spr.digits;
      const unit = glyphs[0]!.width / 5;
      const adv = Math.round(DIGIT_ADVANCE * unit);
      const text = String(n.val);
      const width = adv * (text.length - 1) + glyphs[0]!.width;
      const rise = this.calm ? 0 : NUM_RISE * (1 - (1 - k) * (1 - k)) + (n.crit && k < 0.15 ? 3 * Math.sin((k / 0.15) * Math.PI) : 0);
      // 같은 자리에 겹치지 않게 적마다 조금씩 비켜 놓는다
      const jitter = ((n.id * 7) % 9) - 4;
      const left = sx(n.x + jitter) - (width >> 1);
      const top = sy(n.y - 10 - rise) - glyphs[0]!.height;
      ctx.globalAlpha = (k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4) * dim;
      for (let i = 0; i < text.length; i++) {
        const g = glyphs[text.charCodeAt(i) - 48];
        if (g) ctx.drawImage(g, left + i * adv, top);
      }
    }
    ctx.globalAlpha = 1;
  }

  /** 내가 방금 깎인 양: 머리 위 막대(와 이름) 바로 위에 분홍 숫자로. 예고 공격이 떠 있어도 옅어지지 않는다 (X, top: 막대의 가운데 위, 기기 픽셀) */
  private drawHurt(X: number, top: number, now: number): void {
    const h = this.hurt;
    if (!h) return;
    const k = (now - h.at) / HURT_MS;
    if (k >= 1) {
      this.hurt = null;
      return;
    }
    const { ctx } = this;
    const S = this.scale;
    const glyphs = this.spr.hurtDigits;
    const adv = (DIGIT_ADVANCE * glyphs[0]!.width) / 5;
    const text = [10, ...String(h.val)].map(Number);
    const left = X - ((adv * (text.length - 1) + glyphs[0]!.width) >> 1);
    const name = this.nameK > 0 && this.shown ? this.names.get(this.shown.me.id) : undefined;
    const rise = this.calm ? 0 : Math.round(HURT_RISE * (1 - (1 - k) * (1 - k)) * S);
    const y = top - (name ? this.nameSprite(name, NAME_COLOR.me).height : 0) - S - rise - glyphs[0]!.height;
    ctx.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
    text.forEach((d, i) => ctx.drawImage(glyphs[d]!, left + i * adv, y));
    ctx.globalAlpha = 1;
  }

  /**
   * 체력이 위태로우면(음악이 답답해지는 것과 같은 기준: 30% 이하에 켜고 40% 를 넘으면 끈다) 화면 가장자리에서 분홍빛이 천천히 숨 쉰다.
   * 보스가 오기 전의 가장자리(fx.css 의 fx__edge: 진한 빨강 테두리가 두 번 번쩍)와 달리 테두리 없이 부드럽고, 계속 있다.
   * 번쩍임을 껐거나 동작 줄이기면 숨 쉬지 않고 그대로 켜져 있다
   */
  private drawLow(curr: Snapshot, now: number, dt: number): void {
    const { me } = curr;
    this.low = me.alive && !this.party && me.maxHp > 0 && isLow(this.low, me.hp / me.maxHp);
    this.lowK = Math.max(0, Math.min(1, this.lowK + (this.low ? dt : -dt) / 0.3));
    if (this.lowK === 0) return;
    const { ctx, pxW, pxH } = this;
    const still = this.calm || !this.look.flash;
    ctx.globalAlpha = this.lowK * (still ? 0.75 : 0.7 + 0.3 * Math.sin((now / LOW_BREATH) * Math.PI * 2));
    for (const { art, x, y } of this.lowEdges()) ctx.drawImage(art, x, y);
    ctx.globalAlpha = 1;
  }

  /** 분홍 가장자리 네 변의 그림. 매 프레임 그라데이션을 만들면 그래픽 가속이 없는 기기에서 느리다: 화면 크기나 배율이 바뀔 때만 다시 굽는다 */
  private lowEdges(): readonly { art: Sprite; x: number; y: number }[] {
    const { pxW, pxH } = this;
    const w = LOW_EDGE * this.scale;
    const key = `${pxW},${pxH},${w}`;
    if (this.lowBaked.key === key) return this.lowBaked.edges;
    /** (dx, dy): 화면 끝에서 안쪽으로 가는 방향 */
    const edge = (dx: number, dy: number): { art: Sprite; x: number; y: number } => {
      const art = document.createElement('canvas');
      art.width = dx ? w : pxW;
      art.height = dy ? w : pxH;
      const c = art.getContext('2d')!;
      const g = c.createLinearGradient(dx < 0 ? w : 0, dy < 0 ? w : 0, dx > 0 ? w : 0, dy > 0 ? w : 0);
      g.addColorStop(0, `rgba(243,139,168,${LOW_ALPHA})`);
      g.addColorStop(0.4, `rgba(243,139,168,${LOW_ALPHA * 0.35})`);
      g.addColorStop(1, 'rgba(243,139,168,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, art.width, art.height);
      return { art, x: dx < 0 ? pxW - w : 0, y: dy < 0 ? pxH - w : 0 };
    };
    this.lowBaked = { key, edges: [edge(0, 1), edge(0, -1), edge(1, 0), edge(-1, 0)] };
    return this.lowBaked.edges;
  }

  /** 화면 안에 놓인 원인: 보스와 버그 떼에 덮이지 않게 모든 것 위에 크게 그리고, 이름과 아래를 가리키는 화살표를 붙인다 (X, Y: 원인의 가운데, 기기 픽셀) */
  private drawCause(X: number, Y: number, now: number): void {
    const { ctx } = this;
    const S = this.scale;
    const color = EDGE_COLOR.cause;
    const sp = this.spr.causeBig;
    if (!this.calm) {
      const k = (now % 1000) / 1000;
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = color;
      ctx.lineWidth = S;
      this.circle(X, Y, (8 + 14 * k) * S);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = color;
    this.circle(X, Y, 11 * S);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.drawImage(sp, X - (sp.width >> 1), Y - (sp.height >> 1));
    const tip = Y - (sp.height >> 1) - 2 * S - (this.calm ? 0 : Math.round((0.5 + 0.5 * Math.sin(now / 160)) * 3) * S);
    for (const [grow, fill] of [
      [S, '#11111b'],
      [0, color],
    ] as const) {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(X, tip + grow);
      ctx.lineTo(X - 4 * S - grow, tip - 5 * S - grow);
      ctx.lineTo(X + 4 * S + grow, tip - 5 * S - grow);
      ctx.closePath();
      ctx.fill();
    }
    const ns = this.nameSprite(CAUSE_LABEL, color);
    ctx.drawImage(ns, X - (ns.width >> 1), tip - 6 * S - ns.height);
  }

  /**
   * 화면 밖(또는 HUD 에 가려진) 필드 아이템과 보물상자를 화면 가장자리에 표시한다: 아이템 그림을 담은 상자와 그쪽을 가리키는 화살표.
   * 화면 가운데에서 아이템 쪽으로 가다가 화면 끝이나 HUD 에 닿기 직전에 놓는다 (edge.ts). 보물상자는 가까운 3개까지.
   * 새로 놓인 것은 4초 동안 테두리가 퍼지고, 곧 사라질 것은 깜빡인다 (동작 줄이기 설정에서는 고정된 테두리, 흐리게).
   * 서버가 이미 보내 준 것(필드 아이템은 거리와 상관없이, 보물상자는 미니맵 범위의 두 배 안)만 쓴다.
   * 다른 층이 더한 표시(티켓, 쓰러진 동료: layers.ts 의 marks)도 같은 상자와 화살표로 그린다.
   * 결전의 원인이 놓여 있는 동안에는 그것이 할 일이다: 상자·자석 등은 표시하지 않고(edgeWanted), 원인은 크게, 이름을 붙여, 사라질 때까지 테두리가 퍼진다.
   */
  private drawEdgeItems(curr: Snapshot, sx: (x: number) => number, sy: (y: number) => number, now: number): void {
    const { ctx, pxW, pxH } = this;
    const S = this.scale;
    // HUD 의 자리는 CSS 픽셀로 온다. 캔버스는 기기 픽셀 (조이스틱과 같은 비율)
    const k = pxW / Math.max(1, window.innerWidth);
    const dev = (b: Box): Box => ({ x0: b.x0 * k, y0: b.y0 * k, x1: b.x1 * k, y1: b.y1 * k });
    const hud = this.hudBoxes.map(dev);
    const brief = this.hudBrief.map(dev);
    const hb = this.hudBounds && this.hudBounds.x1 > this.hudBounds.x0 && this.hudBounds.y1 > this.hudBounds.y0 ? dev(this.hudBounds) : null;
    const bounds: Box = hb ?? { x0: 0, y0: 0, x1: pxW, y1: pxH };
    const cx = pxW >> 1;
    const cy = pxH >> 1;

    const present = new Set<number>();
    const hidden: EdgeItem[] = [];
    const { me } = curr;
    const causeOut = me.alive && curr.i.some((it) => FIELD_ITEM_KINDS[it[1]] === 'cause');
    const wanted = edgeWanted(causeOut, me.maxHp > 0 ? me.hp / me.maxHp : 1);
    // 이름의 높이(위아래 여백까지): 같은 글자 크기라 아무 이름으로나 잰다
    const tag = this.nameSprite(CAUSE_LABEL, EDGE_COLOR.cause).height + 2 * S;
    const add = (id: number, wx: number, wy: number, what: EdgeItem['what'], rank: number, fading: boolean): void => {
      present.add(id);
      if (!this.edgeSeen.has(id)) this.edgeSeen.set(id, now);
      const x = sx(wx);
      const y = sy(wy);
      const cause = what === 'cause';
      const label = typeof what === 'string' ? (cause ? CAUSE_LABEL : undefined) : what.label;
      if (hiddenAt(x, y, pxW, pxH, hud)) hidden.push({ id, x, y, what, rank, fading, label, extra: cause ? CAUSE_EXTRA * S : 0, tag: label ? tag : 0 });
      else if (cause && causeOut) this.drawCause(x, y, now);
    };
    for (const it of curr.i) {
      const kind = FIELD_ITEM_KINDS[it[1]];
      if (kind && wanted(kind)) add(it[0], it[2], it[3], kind, kind === 'chest' ? EDGE_RANK.chest : kind === 'cause' ? EDGE_RANK.cause : EDGE_RANK.item, it[4] === 1);
    }
    for (const l of this.layers) for (const m of l.marks?.(curr) ?? []) add(m.id, m.x, m.y, m, m.rank, m.blink === true);
    for (const id of this.edgeSeen.keys()) if (!present.has(id)) this.edgeSeen.delete(id);
    if (hidden.length === 0) return;

    const base = EDGE_HALF * S;
    const arrow = EDGE_ARROW * S;
    // 화면 끝·HUD 에서 띄울 거리: 화살표 끝(어두운 테두리 포함)과, 아이템 쪽으로 들썩이는 거리(2칸)까지 들어가게
    const r = base + arrow + 3 * S;
    const min = EDGE_MIN * S;
    const targets = pickEdgeTargets(hidden, (t) => t.what === 'chest', cx, cy);
    // 몰려 있으면 방향을 조금씩 돌려 겹치지 않게 놓는다 (상자 바깥 테두리끼리 한 칸 띄운다)
    const gap = base * 2 + 3 * S;
    const spots = placeEdge(targets, cx, cy, bounds, hud, r, min, gap);
    /** 이름은 상자를 모두 그린 뒤에 (옆의 상자에 덮이지 않게) */
    const tags: [Sprite, number, number][] = [];

    for (let i = 0; i < targets.length; i++) {
      const t = targets[i]!;
      // 곧 사라질 것은 깜빡인다 (미니맵과 같은 박자)
      if (t.fading && !this.calm && Math.floor(now / 250) % 2 === 0) continue;
      // 화살표는 표시 자리에서 아이템 쪽을 가리킨다 (겹치지 않게 비켜 놓았어도 아이템을 가리키도록)
      const [ox, oy] = spots[i]!;
      const half = base + (t.extra ?? 0);
      // 결전의 원인은 언제나 보인다: 지금 할 일이다
      if (t.what !== 'cause' && brief.some((b) => ox + half > b.x0 && ox - half < b.x1 && oy + half > b.y0 && oy - half < b.y1)) continue;
      const len = Math.hypot(t.x - ox, t.y - oy) || 1;
      const ux = (t.x - ox) / len;
      const uy = (t.y - oy) / len;
      // 아이템 쪽으로 살짝 들썩인다 ("이쪽")
      const nudge = this.calm ? 0 : (0.5 + 0.5 * Math.sin(now / 180)) * 2 * S;
      const x = Math.round(ox + ux * nudge);
      const y = Math.round(oy + uy * nudge);
      const color = typeof t.what === 'string' ? EDGE_COLOR[t.what] : t.what.color;
      if (t.fading && this.calm) ctx.globalAlpha = 0.5;

      // 화살표: 상자 가장자리에서 아이템 쪽으로 (어두운 테두리를 먼저)
      const out = half / Math.max(Math.abs(ux), Math.abs(uy));
      const px = -uy;
      const py = ux;
      const tri = (back: number, tip: number, w: number, fill: string): void => {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(x + ux * tip, y + uy * tip);
        ctx.lineTo(x + ux * back + px * w, y + uy * back + py * w);
        ctx.lineTo(x + ux * back - px * w, y + uy * back - py * w);
        ctx.closePath();
        ctx.fill();
      };
      tri(out - S, out + arrow + S, 4 * S + S, '#11111b');
      tri(out, out + arrow, 4 * S, color);

      // 상자: 어두운 바탕, 아이템 색 테두리, 가운데에 아이템 그림
      ctx.fillStyle = '#11111b';
      ctx.fillRect(x - half - S, y - half - S, half * 2 + 2 * S, half * 2 + 2 * S);
      ctx.fillStyle = color;
      ctx.fillRect(x - half, y - half, half * 2, half * 2);
      ctx.fillStyle = 'rgba(17,17,27,0.88)';
      ctx.fillRect(x - half + S, y - half + S, half * 2 - 2 * S, half * 2 - 2 * S);
      if (typeof t.what === 'string') {
        const sp = t.what === 'cause' ? this.spr.causeBig : this.spr.items[t.what];
        ctx.drawImage(sp, x - (sp.width >> 1), y - (sp.height >> 1));
      } else t.what.icon(ctx, x, y, S);
      if (t.label) {
        const ns = this.nameSprite(t.label, t.what === 'cause' ? color : NAME_COLOR.mate);
        // 화면 밖으로 잘리지 않게: 옆으로는 밀어 넣고, 위가 모자라거나 화살표가 위로 나가면 상자 아래에 적는다
        const above = tagAbove([ox, oy], t, gap);
        // 낮은 화면에서는 상자 바로 아래가 내 머리와 체력 막대일 수 있다: 그때는 상자 옆(내게서 먼 쪽)에 적는다
        const onMe = !above && y < cy && y + half + 2 * S + ns.height > cy - 20 * S && Math.abs(x - cx) < ns.width / 2 + 10 * S;
        if (onMe) tags.push([ns, x >= cx ? x + half + 3 * S : x - half - 3 * S - ns.width, y - (ns.height >> 1)]);
        else tags.push([ns, Math.max(0, Math.min(pxW - ns.width, x - (ns.width >> 1))), above ? y - half - 2 * S - ns.height : y + half + 2 * S]);
      }

      // 새로 놓인 것: 테두리가 퍼져 나간다
      const age = now - (this.edgeSeen.get(t.id) ?? now);
      if (age < EDGE_NEW_MS || t.what === 'cause') {
        const grow = this.calm ? 3 * S : Math.round(S + ((age % 1000) / 1000) * 6 * S);
        ctx.strokeStyle = color;
        ctx.lineWidth = S;
        ctx.strokeRect(x - half - grow + S / 2, y - half - grow + S / 2, half * 2 + grow * 2 - S, half * 2 + grow * 2 - S);
      }
      ctx.globalAlpha = 1;
    }
    for (const [ns, x, y] of tags) ctx.drawImage(ns, x, y);
  }

  /**
   * 화면 위로 내리는 것 (눈 등). 게임과 상관없는 장식이라 화면 좌표로만 다룬다.
   * 카메라가 움직이면 절반만큼 따라 밀려서(시차) 멀리 있는 것처럼 보인다. "동작 줄이기"가 켜져 있으면 그리지 않는다.
   */
  private drawWeather(camX: number, camY: number, dt: number): void {
    // 이긴 순간에는 새해 테마의 종이 가루를 평소보다 훨씬 많이
    const w = this.party && THEMES.newyear.weather ? { ...THEMES.newyear.weather, density: PARTY_DENSITY } : this.theme.weather;
    if (!w || this.calm) return;
    const { ctx, pxW, pxH } = this;
    const S = this.scale;
    const W = pxW / S;
    const H = pxH / S;
    const want = Math.min(MAX_FLAKES, Math.round(((W * H) / 10000) * w.density));
    while (this.flakes.length < want) {
      const c = Math.floor(Math.random() * w.colors.length);
      this.flakes.push({
        x: Math.random() * W,
        y: Math.random() * H,
        v: w.speed[0] + Math.random() * (w.speed[1] - w.speed[0]),
        phase: Math.random() * Math.PI * 2,
        size: Math.random() < 0.25 ? 2 : 1,
        color: w.colors[c]!,
        back: w.backs?.[c],
      });
    }
    if (this.flakes.length > want) this.flakes.length = want;
    const step = Math.min(dt, 0.1);
    const mod = (a: number, m: number): number => ((a % m) + m) % m;
    for (const f of this.flakes) {
      f.y = mod(f.y + f.v * step, H);
      f.phase += step * 1.3;
      const x = mod(f.x + Math.sin(f.phase) * w.sway - camX * 0.5, W);
      const y = mod(f.y - camY * 0.5, H);
      if (f.back === undefined) {
        ctx.fillStyle = f.color;
        ctx.fillRect(Math.round(x * S), Math.round(y * S), f.size * S, f.size * S);
        continue;
      }
      // 종이 조각: 뒤집히는 만큼 높이가 줄었다 늘고, 반대쪽이 보일 때는 뒷면 색
      const turn = Math.cos(f.phase * 2.5);
      const full = f.size + 2;
      const h = 1 + Math.round(Math.abs(turn) * (full - 1));
      ctx.fillStyle = turn > 0 ? f.color : f.back;
      ctx.fillRect(Math.round(x * S), Math.round(y * S) + (((full - h) * S) >> 1), (f.size + 1) * S, h * S);
    }
  }

  /**
   * 공격 영역을 그린다. ground 가 true 면 바닥에 남는 것(웅덩이, 커밋 발자국), false 면 나머지(베기, 번개, 폭발, 광선, 지우기, 세로 띠).
   * 휴대폰에서 영역이 150개쯤 있어도 부드럽도록 사각형·원·선만 쓴다 (그라디언트·그림자 없음).
   * 동작 줄이기 설정(calm)에서는 커지거나 쓸고 지나가는 움직임 없이 옅게 나타났다 흐려지기만 한다
   * (패킷 플러딩의 물결만 예외: 앞의 고리 하나는 퍼진다. 화면보다 커서 다 퍼진 모양으로는 보이지 않고, 언제 맞는지 알려야 한다).
   */
  private drawZones(c: ZoneCtx, ground: boolean): void {
    const { ctx } = this;
    let prevTrail: LiveZone | null = null;
    // 다 퍼졌고 아직 흐려지기 전인 웅덩이들은 한 경로로 모아 한 번에 칠한다 (겹친 곳을 두 번 칠하지 않고, 칠하는 횟수도 준다)
    let pools: Path2D | null = null;
    const steady: LiveZone[] = [];
    for (const z of this.zones.values()) {
      if (z.to <= c.t || (z.gone !== undefined && z.gone <= c.t)) {
        // 시간이 다 된 것은 버린다 (바닥 그리기가 매 프레임 먼저 돈다)
        if (ground) this.zones.delete(z.id);
        continue;
      }
      if (GROUND.has(z.kind) !== ground || z.from > c.t) continue;
      const reach = zoneReach(z);
      if (Math.abs(z.x - c.cx) > c.viewW + reach || Math.abs(z.y - c.cy) > c.viewH + reach) continue;
      if (!z.burst) this.zoneBurst(z);
      if (z.kind === 'trail' && !z.evo) {
        // 커밋 발자국은 가까운 앞 발자국과 선으로 잇는다 (git 그래프처럼). 멀면(다른 사람의 것, 멈췄다 다시 걸음) 잇지 않는다
        if (prevTrail && Math.abs(prevTrail.x - z.x) + Math.abs(prevTrail.y - z.y) < 56) {
          ctx.globalAlpha = this.dim * 0.35 * this.zoneFade(prevTrail, c.t);
          ctx.strokeStyle = '#a6e3a1';
          ctx.lineWidth = c.S;
          ctx.beginPath();
          ctx.moveTo(c.sx(prevTrail.x), c.sy(prevTrail.y));
          ctx.lineTo(c.sx(z.x), c.sy(z.y));
          ctx.stroke();
        }
        prevTrail = z;
      }
      if (z.kind === 'pool' && this.poolSteady(z, c.t)) {
        const X = c.sx(z.x);
        const Y = c.sy(z.y);
        const R = z.size * c.S;
        pools ??= new Path2D();
        pools.moveTo(X + R, Y);
        pools.arc(X, Y, R, 0, Math.PI * 2);
        steady.push(z);
        continue;
      }
      this.drawZone(z, c);
    }
    if (pools) {
      ctx.globalAlpha = this.dim * 0.24;
      ctx.fillStyle = '#74c7ec';
      ctx.fill(pools);
      ctx.globalAlpha = this.dim * 0.6;
      ctx.strokeStyle = '#89dceb';
      ctx.lineWidth = c.S;
      ctx.stroke(pools);
      for (const z of steady) this.drawBubbles(z, c, c.sx(z.x), c.sy(z.y), z.size * c.S, 1);
    }
    ctx.globalAlpha = 1;
  }

  /**
   * 공격 영역이 처음 보일 때 튀는 파편 (번개가 꽂힌 자리의 불똥, 폭발의 불티, 베기의 섬광 등).
   * 진화한 무기의 것은 더 많고 색이 다르다. 동작 줄이기 설정에서는 내지 않는다
   */
  private zoneBurst(z: LiveZone): void {
    z.burst = true;
    if (this.calm) return;
    const e = z.evo;
    switch (z.kind) {
      case 'bolt':
        this.burst(z.x, z.y, e ? 9 : 5, 80, e ? ['#89dceb', '#ffffff'] : ['#f9e2af', '#ffffff'], 1, 0.16);
        break;
      case 'blast':
        if (z.aux === 1) this.burst(z.x, z.y, 6, 70, ['#94e2d5', '#eff1f5'], 1, 0.16);
        else this.burst(z.x, z.y, e ? 16 : 10, 110, e ? ['#cba6f7', '#f5c2e7'] : ['#fab387', '#f9e2af'], e ? 2 : 1, 0.22);
        break;
      case 'trail':
        // 잔디가 돋는 순간: 흙과 새싹이 조금 튄다
        if (e) this.burst(z.x, z.y, 2, 25, ['#a6e3a1', '#7ddc86'], 1, 0.14);
        break;
      case 'slash':
        if (z.aux & 1) {
          this.burst(z.x, z.y, 2, 70, ['#89dceb', '#f5c2e7'], 1, 0.12);
          break;
        }
        this.burst(z.x, z.y, e ? 5 : 3, 60, e ? ['#f9e2af', '#fab387'] : ['#ffffff', '#f9e2af'], 1, 0.12);
        break;
      case 'beam':
        this.burst(z.x, z.y, e ? 6 : 3, 50, e ? ['#b4befe', '#ffffff'] : ['#89dceb', '#ffffff'], 1, 0.18);
        break;
      case 'pool':
      case 'fire':
        this.burst(z.x, z.y, 4, 40, z.kind === 'fire' ? ['#fab387', '#f9e2af'] : ['#89dceb', '#eff1f5'], 1, 0.2);
        break;
      default:
        break;
    }
  }

  /** 웅덩이가 다 퍼졌고 아직 흐려지기 전인지 (그동안은 모양과 색이 변하지 않는다) */
  private poolSteady(z: LiveZone, t: number): boolean {
    return (this.calm || t - z.from >= POOL_GROW) && this.zoneFade(z, t) >= 1;
  }

  /** 웅덩이 안에서 천천히 떠오르는 작은 거품 두 개 (동작 줄이기 설정에서는 가만히) */
  private drawBubbles(z: LiveZone, c: ZoneCtx, X: number, Y: number, r: number, tail: number): void {
    const { ctx } = this;
    ctx.globalAlpha = this.dim * 0.7 * tail;
    ctx.fillStyle = '#eff1f5';
    for (let i = 0; i < 2; i++) {
      const a = z.id * 2.4 + i * 2.6;
      const rise = this.calm ? 0.5 : (c.now / 900 + i * 0.5 + z.id * 0.37) % 1;
      ctx.fillRect(X + Math.round(Math.cos(a) * r * 0.45), Y + Math.round((0.35 - rise * 0.7) * r), c.S, c.S);
    }
  }

  /** 오래 남는 영역이 끝나기 전에 흐려지는 정도 (1 → 0) */
  private zoneFade(z: LiveZone, t: number): number {
    return Math.max(0, Math.min(1, (z.to - t) / Math.min(ZONE_FADE, z.to - z.from)));
  }

  private circle(x: number, y: number, r: number): void {
    this.ctx.beginPath();
    this.ctx.arc(x, y, Math.max(0, r), 0, Math.PI * 2);
  }

  private drawZone(z: LiveZone, c: ZoneCtx): void {
    const { ctx, calm } = this;
    const { S } = c;
    const age = Math.max(0, c.t - z.from);
    /** 0 → 1: 생겨서 사라질 때까지 */
    const p = Math.min(1, age / (z.to - z.from));
    /** 짧은 것(베기·번개·폭발·광선·지우기·띠)은 처음부터 끝까지 흐려진다 */
    const fade = 1 - p;
    const X = c.sx(z.x);
    const Y = c.sy(z.y);
    const R = z.size * S;
    switch (z.kind) {
      case 'pool': {
        // 핫픽스 웅덩이: 옅은 하늘색. 처음에 퍼지듯 커지고, 안에서 작은 거품이 올라온다
        // (다 퍼진 뒤에는 drawZones 가 모아서 한 번에 그린다. 여기는 퍼지는 중이거나 흐려지는 중인 것)
        const tail = this.zoneFade(z, c.t);
        const r = calm ? R : R * Math.min(1, 0.6 + (0.4 * age) / POOL_GROW);
        ctx.globalAlpha = this.dim * 0.24 * tail;
        ctx.fillStyle = '#74c7ec';
        this.circle(X, Y, r);
        ctx.fill();
        ctx.globalAlpha = this.dim * 0.6 * tail;
        ctx.strokeStyle = '#89dceb';
        ctx.lineWidth = S;
        ctx.stroke();
        this.drawBubbles(z, c, X, Y, r, tail);
        break;
      }
      case 'fire': {
        // 금요일 배포: 주황 불바다. 처음에 웅덩이처럼 퍼지고, 안에서 불티 세 개가 위로 날린다 (동작 줄이기 설정에서는 가만히)
        const tail = this.zoneFade(z, c.t);
        const r = calm ? R : R * Math.min(1, 0.6 + (0.4 * age) / POOL_GROW);
        ctx.globalAlpha = this.dim * 0.26 * tail;
        ctx.fillStyle = '#fab387';
        this.circle(X, Y, r);
        ctx.fill();
        ctx.globalAlpha = this.dim * 0.7 * tail;
        ctx.strokeStyle = '#d9773f';
        ctx.lineWidth = S;
        ctx.stroke();
        ctx.globalAlpha = this.dim * 0.85 * tail;
        for (let i = 0; i < 3; i++) {
          const a = z.id * 1.7 + i * 2.1;
          const rise = calm ? 0.5 : (c.now / 700 + i * 0.33 + z.id * 0.29) % 1;
          ctx.fillStyle = i === 1 ? '#f9e2af' : '#fab387';
          ctx.fillRect(X + Math.round(Math.cos(a) * r * 0.5), Y + Math.round((0.4 - rise * 0.9) * r), c.S, c.S);
        }
        break;
      }
      case 'trail': {
        // 커밋 발자국: 속이 빈 작은 초록 고리 (경험치처럼 보이지 않게 납작하고 옅게).
        // 한 사람이 걸으면 수십 개가 깔리므로 넓은 원은 칠하지 않는다 (휴대폰에서 그리기 비용이 크다)
        const tail = this.zoneFade(z, c.t);
        if (z.evo) {
          this.drawGrass(z, X, Y, S, age, tail);
          break;
        }
        ctx.globalAlpha = this.dim * 0.75 * tail;
        ctx.strokeStyle = '#a6e3a1';
        ctx.lineWidth = S;
        this.circle(X, Y, 2.5 * S);
        ctx.stroke();
        break;
      }
      case 'slash': {
        // 베기: 방향으로 뻗는 흰 초승달. 직사각형 판정의 가운데가 (x, y) 다. 추가 값의 맨 아래 비트가 켜진 것은 해커톤이다 (따로 그린다)
        const a = ((z.aux & 0xfe) / 256) * Math.PI * 2;
        const L = R / 2;
        if (z.aux & 1) {
          this.drawStreak(X, Y, L, S, Math.cos(a) < 0 ? -1 : 1, p);
          break;
        }
        const T = R * 0.42;
        ctx.setTransform(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), X, Y);
        ctx.beginPath();
        ctx.moveTo(-L, T * 0.25);
        ctx.quadraticCurveTo(0, -T * 0.95, L, T * 0.25);
        ctx.quadraticCurveTo(0, -T * 0.15, -L, T * 0.25);
        ctx.closePath();
        ctx.globalAlpha = this.dim * (calm ? 0.4 : 0.7) * (1 - p * p);
        ctx.fillStyle = z.evo ? '#f9e2af' : '#eff1f5';
        ctx.fill();
        ctx.globalAlpha *= 0.8;
        ctx.strokeStyle = z.evo ? '#fab387' : '#f9e2af';
        ctx.lineWidth = S;
        ctx.stroke();
        if (z.evo) {
          // Ctrl+C Ctrl+V: 같은 초승달이 하나 더 겹쳐 붙는다 (복사한 것처럼 조금 안쪽에 흰 것)
          ctx.beginPath();
          ctx.moveTo(-L * 0.8, T * 0.55);
          ctx.quadraticCurveTo(0, -T * 0.45, L * 0.8, T * 0.55);
          ctx.quadraticCurveTo(0, T * 0.1, -L * 0.8, T * 0.55);
          ctx.closePath();
          ctx.globalAlpha = this.dim * (calm ? 0.35 : 0.65) * (1 - p);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        break;
      }
      case 'bolt': {
        // 번개: 위에서 내리꽂는 노란 지그재그 + 맞은 자리의 둥근 빛. 모양은 id 로 정해서 프레임마다 바뀌지 않는다
        // (여러 개가 겹치면 진해지므로 속은 옅게, 테두리로 맞은 범위를 보여준다)
        // 진화(HMR)는 하늘색 번개에 갈래가 하나 더 친다
        const boltColor = z.evo ? '#89dceb' : '#f9e2af';
        ctx.globalAlpha = this.dim * (calm ? 0.1 : 0.18) * fade;
        ctx.fillStyle = boltColor;
        this.circle(X, Y, R);
        ctx.fill();
        ctx.globalAlpha = this.dim * (calm ? 0.3 : 0.5) * fade;
        ctx.strokeStyle = boltColor;
        ctx.lineWidth = S;
        ctx.stroke();
        const h = hash(z.id, 7);
        const top = 80 * S;
        ctx.beginPath();
        ctx.moveTo(X + (((h & 15) - 7) * S), Y - top);
        for (let i = 1; i <= 4; i++) {
          const off = i === 4 ? 0 : (((h >>> (i * 5)) % 13) - 6) * S;
          ctx.lineTo(X + off, Y - top + (top * i) / 4);
        }
        if (z.evo) {
          // 두 번째 마디에서 옆으로 갈라지는 짧은 갈래
          const mid = (((h >>> 10) % 13) - 6) * S;
          const side = h & 16 ? 1 : -1;
          ctx.moveTo(X + mid, Y - top / 2);
          ctx.lineTo(X + mid + side * 10 * S, Y - top / 2 + 12 * S);
          ctx.lineTo(X + mid + side * 16 * S, Y - top / 2 + 30 * S);
        }
        ctx.globalAlpha = this.dim * (calm ? 0.5 : 1) * fade;
        ctx.strokeStyle = boltColor;
        ctx.lineWidth = (z.evo ? 4 : 3) * S;
        ctx.lineJoin = 'miter';
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = S;
        ctx.stroke();
        // 꽂힌 자리의 밝은 점 (처음 잠깐)
        if (p < 0.35) {
          ctx.globalAlpha = this.dim * (calm ? 0.4 : 0.9) * (1 - p / 0.35);
          ctx.fillStyle = '#ffffff';
          this.circle(X, Y, (z.evo ? 4 : 3) * S);
          ctx.fill();
        }
        break;
      }
      case 'wipe': {
        // git clean: 주인에게서 퍼져 나가는 얇은 흰·보라 고리 (화면 전체를 번쩍이지 않는다). rm -rf node_modules(aux 1)는 초록
        const r = calm ? R : R * (0.15 + 0.85 * (1 - (1 - p) * (1 - p)));
        ctx.globalAlpha = this.dim * (calm ? 0.45 : 0.85) * fade;
        ctx.strokeStyle = '#eff1f5';
        ctx.lineWidth = 3 * S;
        this.circle(X, Y, r);
        ctx.stroke();
        ctx.globalAlpha *= 0.7;
        ctx.strokeStyle = z.aux === 1 ? '#a6e3a1' : '#cba6f7';
        ctx.lineWidth = 2 * S;
        this.circle(X, Y, r * 0.9);
        ctx.stroke();
        break;
      }
      case 'blast': {
        // 폭발: 주황 원 + 노란 속. 순간 커졌다가 흐려진다.
        // 24시간 모니터링(aux 1)은 청록 고리와 옅은 속: 큰 폭발(반경 72)이 1초에 4번 터져도 눈이 덜 어지럽게, 다른 폭발과도 구분되게
        const r = calm ? R : R * (0.55 + 0.45 * Math.min(1, p * 2.5));
        const watch = z.aux === 1;
        // 진화(보안 키의 반격)는 보랏빛 폭발에 바깥 고리가 하나 더. 넓어서(72) 속은 옅게 칠한다
        const rim = watch ? '#94e2d5' : z.evo ? '#cba6f7' : '#fab387';
        ctx.globalAlpha = this.dim * (calm ? 0.2 : watch ? 0.16 : z.evo ? 0.2 : 0.32) * fade;
        ctx.fillStyle = rim;
        this.circle(X, Y, r);
        ctx.fill();
        ctx.globalAlpha = this.dim * (calm ? 0.4 : 0.8) * fade;
        ctx.strokeStyle = rim;
        ctx.lineWidth = (watch ? 2 : 1) * S;
        ctx.stroke();
        ctx.globalAlpha = this.dim * (calm ? 0.25 : watch ? 0.18 : z.evo ? 0.26 : 0.5) * fade;
        ctx.fillStyle = watch ? '#eff1f5' : z.evo ? '#f5c2e7' : '#f9e2af';
        this.circle(X, Y, r * (watch ? 0.3 : 0.5));
        ctx.fill();
        if (z.evo && !watch) {
          ctx.globalAlpha = this.dim * (calm ? 0.3 : 0.6) * fade;
          ctx.strokeStyle = '#fab387';
          ctx.lineWidth = S;
          this.circle(X, Y, calm ? r * 1.15 : r * (1 + 0.3 * p));
          ctx.stroke();
        }
        break;
      }
      case 'wave': {
        // 패킷 플러딩의 물결: 생긴 자리에서 하늘색 고리가 퍼진다. 앞은 서버의 판정(combat.ts 의 sweepWave)과 같은 식이다:
        // 남는 틱 수(D) 동안 반경까지 고르게 퍼지고, 생긴 틱의 스냅샷(from + 1)에서 이미 한 틱만큼 나가 있다.
        // 뒤로 옅은 고리가 겹 수(aux) - 1 개 따라온다 (그림만. 판정은 하나다). 고리 위에는 패킷 봉투를 놓는다.
        // 원 안은 칠하지 않는다 (방화벽처럼, 큰 원을 칠하면 휴대폰에서 그리는 비용이 크다).
        // 동작 줄이기 설정에서는 앞의 고리 하나만 옅게 그린다 (따라오는 고리와 봉투 없이). 다른 영역처럼 다 퍼진 고리로 그리면
        // 반경(234)이 휴대폰 화면보다 커서 보이지 않고, 언제 어디가 맞는지도 알 수 없다
        const D = Math.max(1, z.to - z.from - 2);
        const k = Math.max(0, Math.min(1, (c.t - z.from) / D));
        const front = R * k;
        const a = 1 - k * k;
        ctx.strokeStyle = '#89b4fa';
        ctx.globalAlpha = this.dim * (calm ? 0.5 : 0.9) * a;
        ctx.lineWidth = (calm ? 1 : 2) * S;
        this.circle(X, Y, front);
        ctx.stroke();
        if (calm) break;
        ctx.lineWidth = S;
        for (let i = 1; i < z.aux; i++) {
          const r = front - i * WAVE_GAP * S;
          if (r <= 0) break;
          ctx.globalAlpha = this.dim * (0.45 / i) * a;
          this.circle(X, Y, r);
          ctx.stroke();
        }
        if (front < 4 * S) break;
        const env = this.spr.shots.packet;
        const n = Math.max(8, Math.min(16, Math.round(front / (15 * S))));
        ctx.globalAlpha = this.dim * a;
        for (let i = 0; i < n; i++) {
          const ang = z.id * 0.7 + (i * Math.PI * 2) / n;
          ctx.drawImage(env, Math.round(X + Math.cos(ang) * front - env.width / 2), Math.round(Y + Math.sin(ang) * front - env.height / 2));
        }
        break;
      }
      case 'band': {
        // 무한 스크롤: 보라색 세로 띠. 밝은 줄이 위에서 아래로 쓸고 지나간다
        const W = R;
        const H = z.aux * 4 * S;
        const left = X - W / 2;
        const top = Y - H / 2;
        // 진화(둠스크롤링)는 주황 띠 (붉은색은 적의 공격에만 쓴다: hazard-draw.ts)
        ctx.globalAlpha = this.dim * (calm ? 0.14 : 0.2) * fade;
        ctx.fillStyle = z.evo ? '#fab387' : '#cba6f7';
        ctx.fillRect(left, top, W, H);
        ctx.globalAlpha = this.dim * (calm ? 0.4 : 0.7) * fade;
        ctx.fillRect(left, top, S, H);
        ctx.fillRect(left + W - S, top, S, H);
        if (!calm) {
          ctx.globalAlpha = this.dim * 0.8 * fade;
          ctx.fillStyle = '#eff1f5';
          ctx.fillRect(left, top + Math.round(H * p) - S, W, 2 * S);
        }
        break;
      }
      case 'beam': {
        // 코드 프리즈: 주인에게서 뻗는 얼음빛 광선 (서버의 판정 폭 FREEZE_BEAM_WIDTH 와 같은 폭)
        const a = (z.aux / 256) * Math.PI * 2;
        ctx.setTransform(Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), X, Y);
        ctx.globalAlpha = this.dim * (calm ? 0.2 : 0.35) * fade;
        ctx.fillStyle = z.evo ? '#b4befe' : '#89dceb';
        ctx.fillRect(0, (-FREEZE_BEAM_WIDTH / 2) * S, R, FREEZE_BEAM_WIDTH * S);
        // 가장자리 한 줄을 조금 더 진하게 (광선의 폭이 보이게)
        ctx.globalAlpha = this.dim * (calm ? 0.3 : 0.5) * fade;
        ctx.fillRect(0, (-FREEZE_BEAM_WIDTH / 2) * S, R, S);
        ctx.fillRect(0, (FREEZE_BEAM_WIDTH / 2 - 1) * S, R, S);
        ctx.globalAlpha = this.dim * (calm ? 0.55 : 0.9) * fade;
        ctx.fillStyle = '#eff1f5';
        ctx.fillRect(0, (z.evo ? -2 : -1) * S, R, (z.evo ? 4 : 2) * S);
        if (z.evo) {
          // 절대영도: 광선 안에 얼음 결정이 반짝인다
          const n = Math.max(3, Math.round(R / (18 * S)));
          const h = hash(z.id, 11);
          ctx.fillStyle = '#ffffff';
          for (let i = 0; i < n; i++) {
            const at = ((i + 0.5) / n) * R;
            const off = ((((h >>> (i % 8) * 3) & 7) - 3.5) * FREEZE_BEAM_WIDTH * S) / 9;
            const tw = calm ? 1 : 0.5 + 0.5 * Math.sin(c.now / 90 + i * 1.7);
            ctx.globalAlpha = this.dim * 0.9 * fade * tw;
            ctx.fillRect(at - S, off, 3 * S, S);
            ctx.fillRect(at, off - S, S, 3 * S);
          }
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        break;
      }
    }
  }

  /**
   * 방화벽: 주인 둘레의 옅은 주황 고리와 천천히 도는 점들 (R 은 기기 픽셀).
   * 원 안을 칠하지 않는다: 반경이 화면의 절반 가까이 되면 휴대폰에서 그리는 비용이 크다
   */
  private drawAura(X: number, Y: number, R: number, now: number): void {
    const { ctx } = this;
    const S = this.scale;
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = '#fab387';
    ctx.lineWidth = 3 * S;
    this.circle(X, Y, R);
    ctx.stroke();
    const n = Math.max(12, Math.min(48, Math.round((Math.PI * 2 * R) / (8 * S))));
    const spin = this.calm ? 0 : now / 1600;
    const d = Math.max(2, Math.round(S * 1.5));
    ctx.globalAlpha = 0.55;
    for (let i = 0; i < n; i++) {
      const a = spin + (i / n) * Math.PI * 2;
      ctx.fillStyle = i % 2 ? '#fab387' : '#f9e2af';
      ctx.fillRect(Math.round(X + Math.cos(a) * R - d / 2), Math.round(Y + Math.sin(a) * R - d / 2), d, d);
    }
    ctx.globalAlpha = 1;
  }

  /**
   * 방해 금지 모드(1.1.0): 방화벽의 주황 불꽃 대신 고요한 파란 고리 두 겹, 그 위를 천천히 도는 노란 초승달 넷.
   * 방화벽처럼 원 안을 칠하지 않는다
   */
  private drawQuiet(X: number, Y: number, R: number, now: number): void {
    const { ctx } = this;
    const S = this.scale;
    ctx.strokeStyle = '#89b4fa';
    ctx.globalAlpha = 0.24;
    ctx.lineWidth = 4 * S;
    this.circle(X, Y, R);
    ctx.stroke();
    ctx.globalAlpha = 0.6;
    ctx.strokeStyle = '#b4befe';
    ctx.lineWidth = S;
    ctx.stroke();
    // 안쪽의 얇은 고리: 숨 쉬듯 아주 천천히 커졌다 작아진다
    ctx.globalAlpha = 0.28;
    this.circle(X, Y, R * (0.86 + (this.calm ? 0 : 0.03 * Math.sin(now / 700))));
    ctx.stroke();
    const spin = this.calm ? 0 : now / 3200;
    const moon = this.spr.moon;
    ctx.globalAlpha = 0.95;
    for (let i = 0; i < 4; i++) {
      const a = spin + (i * Math.PI) / 2 - Math.PI / 4;
      ctx.drawImage(moon, Math.round(X + Math.cos(a) * R) - (moon.width >> 1), Math.round(Y + Math.sin(a) * R) - (moon.height >> 1));
    }
    ctx.globalAlpha = 1;
  }

  /**
   * 잔디 한 칸(1.1.0): GitHub 의 잔디처럼 초록 네모. 자란 단계(심은 뒤 지난 시간. 서버의 피해 배율과 같은 때)마다 밝고 진해지고,
   * 셋째 단계부터 새싹이 보인다. 판정은 칸을 조금 덮는 원이라 네모와 거의 같은 넓이다
   */
  private drawGrass(z: LiveZone, X: number, Y: number, S: number, age: number, tail: number): void {
    const { ctx } = this;
    // age 는 심은 틱의 직전부터 센다
    const stage = Math.max(0, Math.min(GRASS_STAGES - 1, Math.floor((age - 1) / (GRASS_STAGE_SECONDS * TICK_RATE))));
    const [fill, alpha, edge] = GRASS_LOOK[Math.min(GRASS_LOOK.length - 1, stage)]!;
    // 칸 사이가 두 픽셀 벌어지게. 돋을 때는 가운데에서 커진다 (동작 줄이기 설정에서는 바로 제 크기)
    const full = Math.round((z.size * GRASS_CELL - 2) * S);
    const w = this.calm ? full : Math.round(full * Math.min(1, 0.4 + age * 0.2));
    const left = X - (w >> 1);
    const top = Y - (w >> 1);
    ctx.globalAlpha = this.dim * alpha * tail;
    ctx.fillStyle = fill;
    ctx.fillRect(left, top, w, w);
    ctx.fillStyle = edge;
    ctx.fillRect(left, top, w, S);
    ctx.fillRect(left, top + S, S, w - S);
    if (stage < 2) return;
    // 새싹: 칸마다 자리가 조금 다르다
    ctx.globalAlpha = this.dim * 0.9 * tail;
    ctx.fillStyle = stage === 3 ? '#eff1f5' : '#c3f5c0';
    for (let i = 0; i < stage; i++) {
      const h = hash(z.id, i);
      const bx = X + (((h % 11) - 5) * w) / 14;
      const by = Y + ((((h >>> 8) % 9) - 3) * w) / 14;
      const x = Math.round(bx);
      const y = Math.round(by);
      // 줄기 두 칸과 양쪽 잎
      ctx.fillRect(x, y + S, S, 2 * S);
      ctx.fillRect(x - S, y, S, S);
      ctx.fillRect(x + S, y, S, S);
    }
  }

  /**
   * 해커톤의 베기(1.1.0): 스프린트의 초승달 대신, 밤거리를 달리는 불빛처럼 가늘고 긴 하늘색·분홍 줄기. 두께는 판정 폭(HACKATHON_WIDTH)과 같다.
   * 안쪽(내 몸)에서 바깥쪽으로 뻗는다 (동작 줄이기 설정에서는 다 뻗은 채 흐려지기만)
   */
  private drawStreak(X: number, Y: number, L: number, S: number, side: 1 | -1, p: number): void {
    const { ctx, calm } = this;
    const reach = calm ? 1 : Math.min(1, 0.45 + p * 2.2);
    const x0 = X - side * L;
    const tip = x0 + side * L * 2 * reach;
    const T = (HACKATHON_WIDTH / 2) * S;
    const blade = (t: number, back: number): void => {
      ctx.beginPath();
      ctx.moveTo(x0 + side * back, Y);
      ctx.lineTo(x0 + (tip - x0) * 0.6, Y - t);
      ctx.lineTo(tip, Y);
      ctx.lineTo(x0 + (tip - x0) * 0.6, Y + t);
      ctx.closePath();
      ctx.fill();
    };
    ctx.globalAlpha = this.dim * (calm ? 0.4 : 0.6) * (1 - p * p);
    ctx.fillStyle = '#f5c2e7';
    blade(T, 6 * S);
    ctx.globalAlpha = this.dim * (calm ? 0.5 : 0.75) * (1 - p * p);
    ctx.fillStyle = '#89dceb';
    blade(T * 0.62, 10 * S);
    ctx.globalAlpha = this.dim * (calm ? 0.5 : 0.95) * (1 - p);
    ctx.fillStyle = '#ffffff';
    blade(Math.max(S * 0.75, T * 0.2), 16 * S);
  }

  /**
   * 보안 키(1.1.0): 하나로 이어진 고리 대신 방패 조각 다섯이 캐릭터를 두른다. 남은 방패만큼 켜지고 쓴 것은 흐리게 남아, 몇 개 남았는지 보인다.
   * 천천히 돈다 (동작 줄이기 설정에서는 가만히)
   */
  private drawKeyShield(px: number, py: number, S: number, charges: number, now: number): void {
    const { ctx } = this;
    const r = 13 * S;
    const spin = this.calm ? 0 : now / 900;
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = KEY_COLOR;
    this.circle(px, py, r);
    ctx.fill();
    const each = (Math.PI * 2) / KEY_SHIELDS;
    for (let i = 0; i < KEY_SHIELDS; i++) {
      const on = i < charges;
      const a = spin - Math.PI / 2 + i * each;
      ctx.globalAlpha = on ? 0.95 : 0.22;
      ctx.strokeStyle = KEY_COLOR;
      ctx.lineWidth = 2 * S;
      ctx.beginPath();
      ctx.arc(px, py, r, a + each * 0.12, a + each * 0.88);
      ctx.stroke();
      if (!on) continue;
      // 조각 바깥의 밝은 테두리 (금속처럼)
      ctx.strokeStyle = '#f9e2af';
      ctx.lineWidth = S;
      ctx.beginPath();
      ctx.arc(px, py, r + 1.5 * S, a + each * 0.2, a + each * 0.8);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /**
   * 2단계 인증: 캐릭터를 감싸는 고리와 작은 반짝임 (px, py 는 캐릭터 가운데, 기기 픽셀).
   * 색이 남은 방패 수를 알려준다 (1 파랑, 2 초록, 3 노랑). 아주 천천히 숨 쉬듯 (깜빡이지 않는다)
   */
  private drawShield(px: number, py: number, S: number, charges: number, now: number): void {
    const { ctx } = this;
    const color = SHIELD_COLOR[Math.min(SHIELD_COLOR.length, charges) - 1] ?? SHIELD_COLOR[0];
    const r = (11 + (this.calm ? 0 : Math.sin(now / 400) * 0.5)) * S;
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = color;
    this.circle(px, py, r);
    ctx.fill();
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = color;
    ctx.lineWidth = S;
    ctx.stroke();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#eff1f5';
    ctx.fillRect(Math.round(px - r * 0.55), Math.round(py - r * 0.6), 2 * S, S);
    ctx.fillRect(Math.round(px - r * 0.65), Math.round(py - r * 0.6) + S, S, S);
    ctx.globalAlpha = 1;
  }

  /**
   * 보스 밑에 까는 것 (X, Y 는 보스 가운데, 기기 픽셀. h 는 그림의 높이, 기기 픽셀).
   * 보통 보스: 발밑의 그림자와 보라 고리 (미니맵의 보스 표시와 같은 색).
   * 월요일 아침: 붉게 일렁이는 빛과 흩날리는 불티 (검은 몸이 어두운 바닥에서도 바로 보이게. 닿으면 끝이다)
   */
  private drawBossGround(id: EnemyId, X: number, Y: number, h: number, wx: number, wy: number, now: number): void {
    const { ctx } = this;
    const S = this.scale;
    const r = ENEMIES[id].r;
    if (id === 'monday') {
      const pulse = this.calm ? 0.5 : 0.5 + 0.5 * Math.sin(now / 140);
      ctx.fillStyle = '#e64553';
      ctx.globalAlpha = 0.12 + 0.1 * pulse;
      this.circle(X, Y, (r * 2.6 + 3 * pulse) * S);
      ctx.fill();
      ctx.globalAlpha = 0.2 + 0.12 * pulse;
      this.circle(X, Y, r * 1.6 * S);
      ctx.fill();
      ctx.globalAlpha = 1;
      if (!this.calm && this.particles.length < this.maxParticles) {
        const a = Math.random() * Math.PI * 2;
        this.particles.push({ x: wx + Math.cos(a) * r, y: wy + Math.sin(a) * r, vx: Math.cos(a) * 12, vy: -25 - Math.random() * 20, life: 0.3 + Math.random() * 0.3, color: Math.random() < 0.5 ? '#e64553' : '#fab387', size: 1 });
      }
      return;
    }
    if (id === 'outage') {
      // 전면 장애: 경보등의 빛줄기 둘이 바닥을 돌며 훑는다. 장식이라 붉은색이 아니라 옅은 주황이다: 붉으면 맞는 자리(도는 광선)로 보인다
      const spin = this.calm ? 0.6 : now / 620;
      ctx.fillStyle = '#fab387';
      for (let i = 0; i < 2; i++) {
        const a = spin + i * Math.PI;
        for (const [half, alpha] of [[0.3, 0.05], [0.17, 0.06]] as const) {
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.moveTo(X, Y);
          ctx.arc(X, Y, 96 * S, a - half, a + half);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.fillStyle = '#e64553';
      ctx.globalAlpha = 0.1 + (this.calm ? 0.04 : 0.05 * Math.sin(now / 150));
      this.circle(X, Y, r * 1.9 * S);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    const footY = Y + (h >> 1) - S;
    ctx.beginPath();
    ctx.ellipse(X, footY, r * 1.1 * S, r * 0.4 * S, 0, 0, Math.PI * 2);
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#11111b';
    ctx.fill();
    ctx.globalAlpha = this.calm ? 0.6 : 0.5 + 0.25 * Math.sin(now / 300);
    ctx.strokeStyle = '#cba6f7';
    ctx.lineWidth = S;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  /** 보물상자: 금빛이 번지는 원과 위로 솟는 빛줄기, 떠오르는 반짝이 (X, Y 는 상자 가운데, 기기 픽셀) */
  private drawChestGlow(X: number, Y: number, S: number, now: number, seed: number): void {
    const { ctx } = this;
    const pulse = this.calm ? 0.5 : 0.5 + 0.5 * Math.sin(now / 240 + seed);
    ctx.fillStyle = '#f9e2af';
    ctx.globalAlpha = 0.1 + 0.08 * pulse;
    this.circle(X, Y, (17 + 2 * pulse) * S);
    ctx.fill();
    ctx.globalAlpha = 0.14 + 0.1 * pulse;
    this.circle(X, Y, 11 * S);
    ctx.fill();
    // 빛줄기: 멀리서도 상자가 있는 곳을 알 수 있게
    ctx.globalAlpha = 0.16 + 0.12 * pulse;
    ctx.fillRect(X - 3 * S, Y - 40 * S, 6 * S, 36 * S);
    ctx.globalAlpha = 0.3 + 0.2 * pulse;
    ctx.fillRect(X - S, Y - 40 * S, 2 * S, 36 * S);
    if (!this.calm) {
      for (let i = 0; i < 3; i++) {
        const t = (now / 900 + i / 3 + seed * 0.37) % 1;
        const a = seed * 1.7 + i * 2.1;
        const gx = Math.round(X + Math.cos(a) * 10 * S);
        const gy = Math.round(Y - 4 * S - t * 20 * S);
        ctx.globalAlpha = 0.9 * (1 - t);
        ctx.fillRect(gx - S, gy, 3 * S, S);
        ctx.fillRect(gx, gy - S, S, 3 * S);
      }
    }
    ctx.globalAlpha = 1;
  }

  /**
   * 날아가는 것의 꼬리 (X, Y 는 머리, 기기 픽셀. dx, dy 는 한 틱 동안 움직인 거리, 월드 단위).
   * 날아가는 커밋(drill): 초록 줄 (git 그래프의 선처럼). 멀티스레드(bomb): 바늘이 끌고 가는 가는 분홍 실.
   * 감시 새(watch): 날개 빛(노랑)이 남는 짧은 꼬리와 옅은 보라 띠
   */
  private drawTail(kind: 'drill' | 'bomb' | 'watch', X: number, Y: number, dx: number, dy: number, S: number): void {
    const len = Math.hypot(dx, dy);
    if (len < 0.5) return;
    const { ctx } = this;
    const L = (kind === 'drill' ? 12 : kind === 'watch' ? 10 : 16) * S;
    const tx = X - (dx / len) * L;
    const ty = Y - (dy / len) * L;
    ctx.beginPath();
    ctx.moveTo(X, Y);
    ctx.lineTo(tx, ty);
    if (kind === 'watch') {
      ctx.globalAlpha = 0.22;
      ctx.strokeStyle = '#8f6fd1';
      ctx.lineWidth = 3 * S;
      ctx.stroke();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = '#f9e2af';
      ctx.lineWidth = S;
    } else if (kind === 'drill') {
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = '#a6e3a1';
      ctx.lineWidth = 2 * S;
    } else {
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = '#f5c2e7';
      ctx.lineWidth = S;
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private drawBackground(cx: number, cy: number): void {
    const { ctx, pxW, pxH } = this;
    const S = this.scale;
    const camX = cameraPx(cx, S);
    const camY = cameraPx(cy, S);
    const hx = pxW >> 1;
    const hy = pxH >> 1;
    const floor = this.floor;
    ctx.fillStyle = floor.base;
    ctx.fillRect(0, 0, pxW, pxH);
    const size = TILE * S;
    const x0 = Math.floor((camX - hx) / size);
    const y0 = Math.floor((camY - hy) / size);
    const x1 = Math.floor((camX - hx + pxW) / size);
    const y1 = Math.floor((camY - hy + pxH) / size);
    // 1) 칸 무늬 (바둑판 두 색 × 무늬 몇 가지, 칸마다 해시로 고른다)
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const hsh = hash(tx, ty);
        ctx.drawImage(this.tiles[(tx + ty) & 1]![(hsh >>> 20) % TILE_VARIANTS]!, tx * size - camX + hx, ty * size - camY + hy);
      }
    }
    // 2) 흩어진 코드 글자와 소품 (소품은 흐리게: 게임 속 물건과 헷갈리지 않게)
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const hsh = hash(tx, ty);
        const px = tx * size - camX + hx;
        const py = ty * size - camY + hy;
        if (hsh % 6 === 0) {
          const glyph = this.glyphs[hsh % 3 === 0 ? 0 : 1]![(hsh >>> 8) % floor.glyphs.length]!;
          ctx.drawImage(glyph, px + (4 + ((hsh >>> 4) % 10)) * S, py + (4 + ((hsh >>> 12) % 14)) * S);
        } else if (hsh % 13 === 5 && this.props.length > 0) {
          const prop = this.props[(hsh >>> 8) % this.props.length]!;
          ctx.globalAlpha = 0.5;
          ctx.drawImage(prop, px + (3 + ((hsh >>> 4) % 14)) * S, py + (3 + ((hsh >>> 12) % 14)) * S);
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  /**
   * 보스 체력바: 그림 위 가운데에 (기기 픽셀). 폭은 그림 폭과 같고(최소 20 논리 픽셀), 높이는 3 논리 픽셀.
   * 어두운 테두리 안에 남은 만큼 빨강, 줄어든 자리는 어두운 빨강으로 남긴다
   */
  private drawBossHp(cx: number, top: number, spriteW: number, ratio: number): void {
    const { ctx } = this;
    const S = this.scale;
    const w = Math.max(20 * S, spriteW);
    const h = 3 * S;
    const x = Math.round(cx - w / 2);
    const y = Math.round(top - h - 3 * S);
    ctx.fillStyle = '#11111b';
    ctx.fillRect(x - S, y - S, w + 2 * S, h + 2 * S);
    ctx.fillStyle = '#5c1a2b';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#e64553';
    ctx.fillRect(x, y, Math.max(S, Math.round(w * Math.max(0, Math.min(1, ratio)))), h);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(x, y, Math.max(S, Math.round(w * Math.max(0, Math.min(1, ratio)))), S);
  }

  private drawStick(): void {
    const st = this.input.stick;
    if (!st) return;
    const { ctx } = this;
    const k = this.pxW / window.innerWidth;
    const dot = Math.max(2, Math.round(this.scale * 0.6));
    const ring = (x: number, y: number, r: number, color: string): void => {
      ctx.fillStyle = color;
      const px = Math.round(x * k);
      const py = Math.round(y * k);
      for (let a = 0; a < 24; a++) {
        const t = (a / 24) * Math.PI * 2;
        ctx.fillRect(px + Math.round(Math.cos(t) * r), py + Math.round(Math.sin(t) * r), dot, dot);
      }
    };
    ring(st.ox, st.oy, 48 * k, 'rgba(205,214,244,0.35)');
    ring(st.x, st.y, 14 * k, 'rgba(249,226,175,0.8)');
  }
}
