/**
 * 위험 구역(1.2.0): 적이 바닥에 예고하고 때리는 공격. 보스 일곱의 패턴, 새 버그 셋(스택 트레이스, OOM, goto 의 돌진), 장애 알림, 전면 장애가 모두 이것을 쓴다.
 *
 * 구역은 생길 때 모든 것이 정해지고 그 뒤로 바뀌지 않는다. 그래서 한 번만 보내면(스냅샷의 d) 서버의 판정, 화면의 그림, 봇이
 * 같은 순수 함수(hazardHits)로 같은 때 같은 자리를 안다. 자리와 방향의 난수는 보이는 난수(world.rng)를 쓴다: 결과가 바로 화면에 보인다.
 *
 * 모든 공격은 예고하고 때린다. 예고 시간은 가장 느린 캐릭터가 보고 나서 걸어 나올 수 있는 만큼이다 (warnFor). 걸어서 피할 길이 있는지는
 * hazards.test.ts 가 패턴마다 네 캐릭터로 실제 시뮬레이션을 돌려 확인한다: 패턴이나 수치를 바꾸면 그 테스트가 먼저 안다
 */
import { damage } from './combat';
import { EARLY_INVULN, EARLY_TIME, INVULN_SECONDS, MAX_ENEMIES_ALL, PICK_INVULN_SECONDS, TICK_RATE } from './constants';
import { ENEMIES, type EnemyId } from './content';
import { FINALE_TIME } from './finale';
import type { Snapshot } from './protocol';
import { strike, type Blow } from './report';
import { spawnEnemy, type Enemy, type Player, type World } from './sim';
import { moveSpeedOf } from './stats';

/**
 * 구역의 종류. 순서가 곧 통신에서 쓰는 번호다 (4비트, 16종까지): 뒤에만 붙인다. 지난 틱 k = 지금 틱 - born - warn (0 에 때리기 시작한다)
 * - blast: 원. k = 0 에 한 번
 * - lane: (x, y) 에서 a 방향으로 길이 len, 폭의 반이 r 인 띠. live 틱 동안 앞에서부터 훑는다 (돌진)
 * - wave: (x, y) 에서 live 틱 동안 len 까지 퍼지는 고리. 두께의 반이 r, 빈틈이 ex 개 (a 가 첫 빈틈의 가운데, 반각은 WAVE_GAP)
 * - ball: (x, y) 에서 a 방향으로 live 틱 동안 len 만큼 날아가는 반경 r 의 탄 (작아서 이것만 그림과 똑같이 r + HAZARD_PAD 로 판정한다)
 * - sweep: (x, y) 를 축으로 길이 len, 폭의 반이 r 인 광선. a 에서 시작해 live 틱 동안 ex/128 × 반 바퀴를 돈다 (음수면 반대쪽)
 * - pool: 원. live 틱 동안 POOL_EVERY 틱마다
 */
export const HAZARD_KINDS = ['blast', 'lane', 'wave', 'ball', 'sweep', 'pool'] as const;
export type HazardKind = (typeof HAZARD_KINDS)[number];

/** 언제 어디를 때리는지 정하는 데 필요한 모든 것 (화면은 스냅샷의 한 줄에서 hazardOf 로 만든다) */
export interface HazardShape {
  kind: HazardKind;
  x: number;
  y: number;
  /** 판정하는 크기(px). 뜻은 종류마다 다르다 (HAZARD_KINDS). 화면은 이보다 HAZARD_PAD 만큼 크게 그린다 */
  r: number;
  /** 방향 (0~255, 256 이 한 바퀴) */
  a: number;
  len: number;
  /** 종류마다 다른 값 (-128~127). wave: 빈틈의 수, sweep: 도는 각. 나머지는 0 */
  ex: number;
  /** 생긴 틱, 예고하는 틱 수, 때리는 틱 수 */
  born: number;
  warn: number;
  live: number;
}

export interface Hazard extends HazardShape {
  id: number;
  /** 맞은 사람의 피해 (방어를 빼기 전) */
  power: number;
  /** 시전한 적의 id. 없으면 -1 (장애 알림) */
  by: number;
  /** 시전한 적의 종류 (쓰러진 까닭을 적는 데 쓴다. 장애 알림은 null) */
  from: EnemyId | null;
  /** 졸개에게 주는 피해 (0 이면 사람만 다친다) */
  mob: number;
  /** 이미 맞은 사람들의 id (서버만 쓴다. pool 은 쓰지 않는다) */
  hit?: Set<number>;
}

/** 한 월드에 동시에 있을 수 있는 구역 수 (서버 CPU 와 전송량). 넘으면 놓지 않는다 */
export const MAX_HAZARDS = 80;
/** 그림은 판정보다 이만큼(px) 크다: 붉은 자리 끝에 살짝 걸친 것은 맞지 않는다 */
export const HAZARD_PAD = 3;
/** wave 의 빈틈 하나의 반각(rad) */
export const WAVE_GAP = 0.5;
/** pool 이 때리는 간격(틱) */
export const POOL_EVERY = TICK_RATE / 2;
/** 예고 시간의 기준: 보고 움직이기까지(초)와, 가장 느린 캐릭터(시니어)가 걷는 속도(px/s) */
const REACT_SECONDS = 0.45;
const SLOWEST_WALK = 65;

const TAU = Math.PI * 2;
/** 바이트 방향(0~255) ↔ 각도(rad) */
export const hazardAngle = (a: number): number => (a / 256) * TAU;
export const hazardByte = (rad: number): number => Math.round((((rad % TAU) + TAU) % TAU) / TAU * 256) & 255;

/** 가운데에서 escape(px) 만큼 걸어 나와야 할 때의 예고 시간(틱). 어느 캐릭터든 보고 나서 걸어 나올 수 있다 */
export const warnFor = (escape: number): number => Math.ceil(TICK_RATE * (REACT_SECONDS + (escape + 2) / SLOWEST_WALK));

/** 점 (px, py) 에서 선분 (ax, ay)-(bx, by) 까지의 거리 */
function segmentDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2)) : 0;
  return Math.hypot(px - ax - vx * t, py - ay - vy * t);
}

/** 틱 tick 에 (x, y) 에 발을 둔 사람이 이 구역에 맞는지. 서버의 판정·화면·봇이 함께 쓴다 (이미 맞았는지는 보지 않는다) */
export function hazardHits(h: HazardShape, tick: number, x: number, y: number): boolean {
  const k = tick - h.born - h.warn;
  if (k < 0 || k >= h.live) return false;
  const a = hazardAngle(h.a);
  switch (h.kind) {
    case 'blast':
      return k === 0 && (x - h.x) ** 2 + (y - h.y) ** 2 < h.r * h.r;
    case 'pool':
      return k % POOL_EVERY === 0 && (x - h.x) ** 2 + (y - h.y) ** 2 < h.r * h.r;
    case 'lane': {
      // 한 틱에 지나간 토막. 몸이 들어갈 만큼(6px) 뒤까지 본다
      const step = h.len / h.live;
      const from = Math.max(0, step * k - 6);
      const to = step * (k + 1);
      return segmentDist(x, y, h.x + Math.cos(a) * from, h.y + Math.sin(a) * from, h.x + Math.cos(a) * to, h.y + Math.sin(a) * to) < h.r;
    }
    case 'ball': {
      const step = h.len / h.live;
      return segmentDist(x, y, h.x + Math.cos(a) * step * k, h.y + Math.sin(a) * step * k, h.x + Math.cos(a) * step * (k + 1), h.y + Math.sin(a) * step * (k + 1)) < h.r + HAZARD_PAD;
    }
    case 'wave': {
      const step = h.len / h.live;
      const d = Math.hypot(x - h.x, y - h.y);
      if (d < step * k - h.r || d > step * (k + 1) + h.r) return false;
      const th = Math.atan2(y - h.y, x - h.x);
      for (let i = 0; i < h.ex; i++) {
        let off = th - a - (i / h.ex) * TAU;
        off -= Math.round(off / TAU) * TAU;
        if (Math.abs(off) < WAVE_GAP) return false;
      }
      return true;
    }
    case 'sweep': {
      const b = a + (h.ex / 128) * Math.PI * ((k + 1) / h.live);
      return segmentDist(x, y, h.x, h.y, h.x + Math.cos(b) * h.len, h.y + Math.sin(b) * h.len) < h.r;
    }
  }
}

/** 스냅샷의 한 줄(d) → 모양. tick 은 그 줄을 실어 온 스냅샷의 틱 (나이로 생긴 틱을 되짚는다). 모르는 종류면 null */
export function hazardOf(row: Snapshot['d'][number], tick: number): (HazardShape & { id: number; by: number }) | null {
  const kind = HAZARD_KINDS[row[1]];
  if (!kind) return null;
  return { id: row[0], kind, x: row[2], y: row[3], r: row[4], a: row[5], len: row[6], ex: row[7], warn: row[8], live: row[9], by: row[10], born: tick - row[11] };
}

/** 놓을 구역. 빠진 것은 0 (by 는 -1, from 은 null). delay: 그만큼(틱) 늦게 터진다 (예고가 그만큼 길어진다) */
export type HazardSpec = Pick<Hazard, 'kind' | 'x' | 'y' | 'r' | 'warn' | 'live' | 'power'> & Partial<Pick<Hazard, 'a' | 'len' | 'ex' | 'by' | 'from' | 'mob'>> & { delay?: number };

/**
 * 구역 하나를 놓는다. 가득 찼으면(MAX_HAZARDS) 놓지 않고 null.
 * 크기·방향·길이·시간은 여기서 정수로 맞춘다: 스냅샷에는 정수로 실리므로, 맞추지 않으면 화면이 그린 것과 서버가 때린 것이 어긋난다
 * (방향은 0~255 안으로, 때리는 시간은 적어도 한 틱)
 */
export function addHazard(world: World, s: HazardSpec): Hazard | null {
  if (world.hazards.length >= MAX_HAZARDS) return null;
  const h: Hazard = {
    id: world.nextId++, kind: s.kind, x: s.x, y: s.y, r: Math.round(s.r), a: Math.round(s.a ?? 0) & 255, len: Math.round(s.len ?? 0), ex: Math.round(s.ex ?? 0),
    born: world.tick, warn: Math.max(0, Math.round(s.warn + (s.delay ?? 0))), live: Math.max(1, Math.round(s.live)), power: s.power, by: s.by ?? -1, from: s.from ?? null, mob: s.mob ?? 0,
  };
  world.hazards.push(h);
  return h;
}

/**
 * 구역을 제 시간보다 일찍 치운다 (시전자가 쓰러졌다, 사람에게 맞은 탄, 전면 장애의 단계가 바뀐다, 30:00 에 적이 모두 사라진다).
 * 화면은 구역을 한 번만 받아 기억하고 있으므로, world.hazards 에서 바로 빼면 붉은 자리가 그대로 남는다: 꼭 이것으로 치운다 (zr 로 알린다)
 */
export function dropHazards(world: World, which: (h: Hazard) => boolean): void {
  world.hazards = world.hazards.filter((h) => {
    if (!which(h)) return true;
    world.gone.push({ id: h.id, tick: world.tick });
    return false;
  });
}

/* ───────────── 언제, 얼마나 세게 (봇으로 맞춘 값. 한곳에 모아 둔다: 바꿔 재기 쉽게) ───────────── */

/** 공격의 피해는 from 분을 넘긴 1분마다 perMinute 씩 세진다 (장애 알림은 제 식이 있어 곱하지 않는다). 28분이면 3배 */
export const HAZARD_GROWTH = { from: 8, perMinute: 0.1 };
/**
 * 사람과 이만큼(px) 안쪽에 있을 때만 공격을 시작한다: 휴대폰 세로 화면은 좌우 98px 까지만 보인다. 화면 밖에서 준비한 공격에 맞지 않게 한다.
 * 가로 화면은 위아래가 98px 이지만, 시전자의 자리에서 시작하는 것은 모두 사람 쪽으로 다가오는 모양(돌진, 탄, 고리, 광선)이라 맞기 전에 예고가 보인다
 */
export const ATTACK_WINDOW = { dx: 90, dy: 150 };
/** 보스가 둘이면 하나가 시작하고 이만큼(틱, 0.8초) 지나야 다른 하나가 시작한다: 두 예고가 한꺼번에 뜨지 않게 */
export const BOSS_STAGGER = 16;
/** 장애 알림: from ~ until 분. every 초마다, 1분마다 faster 씩 짧아져 floor 배까지. 피해는 base + perMinute × 분. 사람마다 1개, two 분부터 2개, three 분부터 3개 */
export const ALERT = { from: 12, until: 28, every: 5, faster: 0.035, floor: 0.35, r: 44, base: 2, perMinute: 0.9, two: 16, three: 20, perTick: 6 };
/** 스택 트레이스와 OOM 을 내는 때: from 분부터 every 초마다 확인해 최대 min(most, 1 + 분/per) 마리 */
export const THREATS = {
  stack_trace: { from: 3, every: 5, most: 6, per: 3 },
  oom: { from: 4, every: 8, most: 5, per: 4 },
};
/** goto 의 돌진: 한 사람 둘레에 most 개까지, 한 마리는 every ~ every + jitter 틱에 한 번 */
export const GOTO_DASH = { most: 1, every: 200, jitter: 60 };

/** 지금의 공격 배율 (HAZARD_GROWTH) */
export const hazardScale = (world: World): number => 1 + HAZARD_GROWTH.perMinute * Math.max(0, world.time / 60 - HAZARD_GROWTH.from);

/* ───────────── 생각하는 적 ───────────── */

/** 생각하는 적의 상태 (Enemy.brain). 보스와 새 버그만 가진다: 나머지는 예전처럼 걷기만 한다 */
export interface Brain {
  /** 다음 공격을 시작할 수 있는 틱, 이 틱까지는 멈춰 서 있다, 지금까지 공격한 횟수(패턴을 번갈아 쓴다) */
  next: number;
  rest: number;
  n: number;
  /** 돌진하는 중이면 그 띠와 이어서 돌진한 횟수 */
  dash?: Hazard;
  dashes: number;
  /** 멈춰 서 있는 자리: 준비하는 동안 다른 버그에 떠밀려 예고와 몸이 어긋나지 않게 한다 */
  x: number;
  y: number;
  /** 얼어서 준비를 거뒀다 (한 번 얼 때 한 번만 거둔다) */
  cold?: boolean;
}

/** 위험 구역을 놓는 시계들 (World.threat) */
export interface ThreatClock {
  /** 다음 장애 알림까지 남은 시간(초)과, 지금까지 알린 횟수 (한 틱의 상한에 걸릴 때 늘 같은 사람만 덜 받지 않게 돌아가며 먼저 놓는다) */
  alert: number;
  alerts: number;
  /** 마지막으로 공격을 시작한 보스의 id 와 그 틱 (BOSS_STAGGER) */
  bossBy: number;
  bossAt: number;
}
export const newThreatClock = (): ThreatClock => ({ alert: ALERT.every, alerts: 0, bossBy: -1, bossAt: -BOSS_STAGGER });

/** 공격 하나를 시작한다. 시작했으면 true (쉼과 다음 때도 정한다). 아직 멀거나 자리가 없으면 false: 계속 걸어온다 */
type Attack = (world: World, e: Enemy, brain: Brain, target: Player, dist: number) => boolean;

/** 시전자가 놓는 구역. 피해는 분에 따라 세진다 */
function cast(world: World, e: Enemy, s: HazardSpec): Hazard | null {
  return addHazard(world, { ...s, power: Math.round(s.power * hazardScale(world)), by: e.id, from: e.type });
}

/** 시전자의 자리에서 시작하는 공격을 지금 시작해도 되는지: 사람의 화면 안에 있고, 구역 n 개를 놓을 자리가 있다 */
function ready(world: World, e: Enemy, target: Player, n: number): boolean {
  return Math.abs(e.x - target.x) <= ATTACK_WINDOW.dx && Math.abs(e.y - target.y) <= ATTACK_WINDOW.dy && hasRoom(world, n);
}
/** 여러 구역이 한 벌인 공격은 다 놓을 수 있을 때만 시작한다 (반쪽만 놓인 줄이나 고리가 되지 않게) */
const hasRoom = (world: World, n: number): boolean => world.hazards.length + n <= MAX_HAZARDS;

/** 이번 공격을 시작하고 rest 틱 동안 서 있다가, next 틱 뒤에 다음 공격을 할 수 있다 */
function pace(world: World, brain: Brain, rest: number, next: number): void {
  brain.rest = world.tick + rest;
  brain.next = world.tick + next;
}

const towards = (e: Enemy, p: { x: number; y: number }): number => Math.atan2(p.y - e.y, p.x - e.x);
/** 지금 가는 대로 계속 가면 seconds 초 뒤에 있을 자리 (서 있으면 그 자리) */
function ahead(p: Player, seconds: number): { x: number; y: number } {
  const far = moveSpeedOf(p) * seconds;
  return { x: p.x + p.dx * far, y: p.y + p.dy * far };
}

/** 돌진: 멈춰서 at 쪽으로 띠를 긋고, 띠를 따라 speed(px/s)로 달리고(think 가 몸을 옮긴다), rest 틱 쉰다 */
function dash(world: World, e: Enemy, brain: Brain, at: { x: number; y: number }, s: { r: number; len: number; speed: number; power: number; rest: number }): boolean {
  const h = cast(world, e, { kind: 'lane', x: e.x, y: e.y, r: s.r, a: hazardByte(towards(e, at)), len: s.len, warn: warnFor(s.r), live: Math.max(2, Math.round((s.len / s.speed) * TICK_RATE)), power: s.power });
  if (!h) return false;
  brain.dash = h;
  brain.rest = world.tick + h.warn + h.live + s.rest;
  return true;
}

/** 시전자 둘레로 퍼지는 탄 n 발. 사람은 첫 두 발의 사이에 선다 */
function ring(world: World, e: Enemy, target: Player, s: { n: number; len: number; live: number; power: number }): void {
  const a = towards(e, target) + Math.PI / s.n;
  for (let i = 0; i < s.n; i++) cast(world, e, { kind: 'ball', x: e.x, y: e.y, r: 5, a: hazardByte(a + (i / s.n) * TAU), len: s.len, warn: 14, live: s.live, power: s.power });
}

/**
 * 원 n 개가 0.45초(9틱)씩 늦게 터진다. 첫 원은 발밑, 나머지는 가던 대로 가면 터질 때 딱 밟는 자리다:
 * 서 있어도 맞고 곧게 가도 맞으니 길을 꺾어야 한다
 */
function chase(world: World, e: Enemy, target: Player, s: { n: number; r: number; power: number }): void {
  const warn = warnFor(s.r);
  for (let i = 0; i < s.n; i++) {
    const delay = i * 9;
    cast(world, e, { kind: 'blast', ...ahead(target, i === 0 ? 0 : (warn + delay) / TICK_RATE), r: s.r, warn, delay, live: 1, power: s.power });
  }
}

/** 사람을 가운데 둔 줄 2 × side + 1 개(간격 52px). delay 틱 뒤에 반 칸 옮겨 한 번 더 온다: 줄 사이에 섰다가, 터지면 방금 터진 줄로 옮겨 선다 */
function stripes(world: World, e: Enemy, target: Player, s: { side: number; reach: number; delay: number; power: number; across: boolean }): void {
  for (let k = 0; k < 2; k++) {
    for (let i = -s.side; i <= s.side; i++) {
      const off = i * 52 + k * 26;
      const from = s.across ? { x: target.x - s.reach, y: target.y + off, a: 0 } : { x: target.x + off, y: target.y - s.reach, a: 64 };
      cast(world, e, { kind: 'lane', ...from, r: 11, len: s.reach * 2, warn: warnFor(13), delay: k * s.delay, live: 6, power: s.power });
    }
  }
}

/** 시전자를 축으로 반 바퀴 도는 광선 beams 개 (둘이면 마주 본다). 사람보다 1.2rad 뒤에서 시작해 사람 쪽으로 돈다: 같이 돌거나, 끝 밖으로 나간다 */
function beams(world: World, e: Enemy, target: Player, s: { beams: number; len: number; warn: number; live: number; power: number }): void {
  const dir = world.rng() < 0.5 ? 1 : -1;
  const a = towards(e, target) - dir * 1.2;
  for (let i = 0; i < s.beams; i++) cast(world, e, { kind: 'sweep', x: e.x, y: e.y, r: 7, a: hazardByte(a + i * Math.PI), len: s.len, ex: dir * 127, warn: s.warn, live: s.live, power: s.power });
}

/** 빈틈이 셋인 고리 하나 */
function wave(world: World, e: Enemy, s: { len: number; warn: number; live: number; power: number; delay?: number }): void {
  cast(world, e, { kind: 'wave', x: e.x, y: e.y, r: 6, a: Math.floor(world.rng() * 256), ex: 3, ...s });
}

/** 전면 장애의 세 단계 (finale.ts 가 단계를 바꾼다) */
const outage: Attack = (world, e, brain, target, dist) => {
  if (dist > 240) return false;
  const near = ready(world, e, target, 10);
  switch (e.phase ?? 0) {
    case 0: // 알림 폭주: 가는 쪽 앞에 원 넷 / 탄 열 발. 화면 밖에 있으면 원만 온다
      if (brain.n % 2 === 0 || !near) {
        if (!hasRoom(world, 4)) return false;
        chase(world, e, target, { n: 4, r: 34, power: 20 });
        pace(world, brain, 36, 76);
      } else {
        ring(world, e, target, { n: 10, len: 280, live: 62, power: 14 });
        pace(world, brain, 24, 60);
      }
      break;
    case 1: // 도미노: 세로줄과 가로줄이 번갈아
      if (!hasRoom(world, 14)) return false;
      stripes(world, e, target, { side: 3, reach: 200, delay: 15, power: 20, across: brain.n % 2 === 1 });
      pace(world, brain, 40, 82);
      break;
    default: // 롤백 불가: 마주 보는 광선 둘 / 고리 두 겹. 둘 다 보스에게서 나오니, 화면 밖에 있으면 첫 단계처럼 원이 온다
      if (!near) {
        if (!hasRoom(world, 4)) return false;
        chase(world, e, target, { n: 4, r: 34, power: 20 });
        pace(world, brain, 36, 76);
      } else if (brain.n % 2 === 0) {
        beams(world, e, target, { beams: 2, len: 210, warn: 20, live: 86, power: 20 });
        pace(world, brain, 108, 116);
      } else {
        for (let i = 0; i < 2; i++) wave(world, e, { len: 260, warn: 20, delay: i * 22, live: 52, power: 16 });
        pace(world, brain, 50, 100);
      }
  }
  brain.n++;
  return true;
};

/** 생각하는 적과 그 공격. 여기에 없는 적은 걷기만 한다. 보스마다 읽는 법이 다르다 */
const ATTACKS: Partial<Record<EnemyId, Attack>> = {
  /** 급발진: 나를 보고 곧게 달려온다. 시간이 갈수록 이어서 두 번, 세 번이고, 이어지는 것은 내가 갈 자리를 노린다 → 옆으로 비키고, 다시 꺾는다 */
  boss_bug(world, e, brain, target, dist) {
    if (dist > 180 || !ready(world, e, target, 1)) return false;
    const at = brain.dashes === 0 ? target : ahead(target, warnFor(14) / TICK_RATE + dist / 300);
    if (!dash(world, e, brain, at, { r: 14, len: 150, speed: 300, power: 18, rest: 8 })) return false;
    const minute = world.time / 60;
    if (++brain.dashes >= (minute < 8 ? 1 : minute < 17 ? 2 : 3)) {
      brain.dashes = 0;
      brain.rest += 10;
      brain.next = world.tick + 100;
    } else brain.next = brain.rest;
    return true;
  },
  /** 다 내가 할게: 가는 쪽 앞에 원 셋 / 탄 여덟 발 → 가던 길을 꺾는다. 화면 밖에 있으면 원만 온다 */
  god_class(world, e, brain, target, dist) {
    if (dist > 230) return false;
    if (brain.n % 2 === 0 || !ready(world, e, target, 8)) {
      if (!hasRoom(world, 3)) return false;
      chase(world, e, target, { n: 3, r: 32, power: 15 });
      pace(world, brain, 30, 80);
    } else {
      ring(world, e, target, { n: 8, len: 260, live: 58, power: 10 });
      pace(world, brain, 24, 70);
    }
    brain.n++;
    return true;
  },
  /** 한 덩어리 배포: 크게 내리찍고(졸개도 다친다) 고리가 퍼진다 → 물러난 다음 빈틈에 선다 */
  monolith(world, e, brain, target, dist) {
    if (dist > 120 || !ready(world, e, target, 2)) return false;
    const warn = warnFor(66);
    cast(world, e, { kind: 'blast', x: e.x, y: e.y, r: 66, warn, live: 1, power: 22, mob: 40 + 20 * (world.time / 60) });
    wave(world, e, { len: 240, warn, live: 48, power: 12 });
    pace(world, brain, 50, 120);
    return true;
  },
  /** 건드리면 터짐: 내 자리와 둘레에 5초 동안 남는 웅덩이 → 자리를 옮긴다 */
  legacy_code(world, e, brain, target, dist) {
    if (dist > 220 || !hasRoom(world, 5)) return false;
    for (let i = 0; i < 5; i++) {
      const a = world.rng() * TAU;
      const d = i === 0 ? 0 : 36 + world.rng() * 70;
      cast(world, e, { kind: 'pool', x: target.x + Math.cos(a) * d, y: target.y + Math.sin(a) * d, r: 24, warn: warnFor(24), live: 100, power: 8 });
    }
    pace(world, brain, 20, 200);
    return true;
  },
  /** 꼬인 호출: 내 자리에서 엇갈리는 줄 셋, 곧이어 틀어서 셋 → 줄과 줄 사이의 부채꼴로 */
  spaghetti(world, e, brain, target, dist) {
    if (dist > 230 || !hasRoom(world, 6)) return false;
    const a0 = world.rng() * Math.PI;
    for (let k = 0; k < 2; k++) {
      const { x, y } = ahead(target, k * 0.6);
      for (let i = 0; i < 3; i++) {
        const a = a0 + (i / 3) * Math.PI + k * 0.5;
        cast(world, e, { kind: 'lane', x: x - Math.cos(a) * 130, y: y - Math.sin(a) * 130, r: 9, a: hazardByte(a), len: 260, warn: warnFor(20), delay: k * 18, live: 4, power: 14 });
      }
    }
    pace(world, brain, 36, 120);
    return true;
  },
  /** 천공 카드: 세로줄 다섯, 반 칸 옮겨 다섯. 다음 차례는 가로줄 → 줄 사이에 섰다가 한 칸 옮긴다 */
  mainframe(world, e, brain, target, dist) {
    if (dist > 230 || !hasRoom(world, 10)) return false;
    stripes(world, e, target, { side: 2, reach: 180, delay: 16, power: 15, across: brain.n++ % 2 === 1 });
    pace(world, brain, 40, 200);
    return true;
  },
  /** 99에서 00으로: 시계바늘 광선. 12분 뒤에는 두 줄 → 같이 돌거나 끝 밖으로 */
  y2k(world, e, brain, target, dist) {
    if (dist > 190 || !ready(world, e, target, 2)) return false;
    beams(world, e, target, { beams: world.time > 12 * 60 ? 2 : 1, len: 190, warn: 18, live: 90, power: 16 });
    pace(world, brain, 110, 170);
    return true;
  },
  outage,

  /** 스택 트레이스: 멀찍이 멈춰서 느린 탄 하나. 구역이 많으면 자세만 잡고 쏘지 않는다 (보스의 자리를 남긴다) */
  stack_trace(world, e, brain, target, dist) {
    if (dist > 170 || !ready(world, e, target, 0)) return false;
    if (world.hazards.length < MAX_HAZARDS / 2) cast(world, e, { kind: 'ball', x: e.x, y: e.y, r: 4, a: hazardByte(towards(e, target)), len: 230, warn: TICK_RATE / 2, live: 58, power: 8 });
    pace(world, brain, 16, 60 + Math.floor(world.rng() * 20));
    return true;
  },
  /**
   * OOM: 곁에서 부풀다가 터진다. 옆의 버그도 다친다 (runHazards 가 터뜨리고 스스로도 사라진다).
   * 터지는 반경(44)보다 안쪽까지 와서 멈춘다: 딱 그 거리에서 멈추면 가만히 서 있는 사람이 맞지 않는다
   */
  oom(world, e, brain, target, dist) {
    if (dist > 38) return false;
    const h = cast(world, e, { kind: 'blast', x: e.x, y: e.y, r: 44, warn: warnFor(44), live: 1, power: 18, mob: 60 + 25 * (world.time / 60) });
    if (!h) return false;
    pace(world, brain, h.warn + 1, h.warn + 1);
    return true;
  },
  /** goto: 짧게 돌진한다 */
  goto(world, e, brain, target, dist) {
    if (dist > 130 || !ready(world, e, target, 1)) return false;
    let n = 0;
    for (const h of world.hazards) if (h.from === 'goto' && (h.x - target.x) ** 2 + (h.y - target.y) ** 2 < 300 ** 2) n++;
    if (n >= GOTO_DASH.most || !dash(world, e, brain, target, { r: 8, len: 130, speed: 260, power: 8, rest: 12 })) return false;
    brain.next = world.tick + GOTO_DASH.every + Math.floor(world.rng() * GOTO_DASH.jitter);
    return true;
  },
};

/** 이 종류의 적이 나올 때 줄 생각: 첫 공격은 나온 지 2~4초 뒤부터. 걷기만 하는 적은 undefined (난수도 쓰지 않는다). sim.ts 의 spawnEnemy 가 부른다 */
export function brainFor(world: World, type: EnemyId): Brain | undefined {
  if (!ATTACKS[type]) return undefined;
  return { next: world.tick + 40 + Math.floor(world.rng() * 40), rest: 0, n: 0, dashes: 0, x: 0, y: 0 };
}

/** 이만큼(px)보다 많이 옮겨졌으면 떠밀린 것이 아니라 밀쳐 낸 것이다 (되살아난 사람이 둘레를 비웠다): 제자리로 돌려놓지 않는다 */
const SHOVED = 24;

/**
 * 생각하는 적 한 마리의 차례. target 은 가장 가까운 사람, dist 는 그 거리.
 * true 를 돌려주면 이번 틱에는 걷지도 닿지도 않는다 (공격을 준비하거나 돌진하는 중. 자리는 이 함수가 옮긴다).
 * sim.ts 의 적 이동이 부른다: 얼어 있는 적과 한 방향으로만 가는 적(fixed)은 오지 않는다
 */
export function think(world: World, e: Enemy, target: Player, dist: number): boolean {
  const b = e.brain!;
  const t = world.tick;
  b.cold = false;
  if (b.dash) {
    // 몸은 띠의 판정과 똑같이 간다: 떠밀린 자리가 아니라 띠 위의 자리로 옮긴다
    const { x, y, a, len, live, born, warn } = b.dash;
    const k = t - born - warn;
    const go = (len * Math.max(0, Math.min(live, k + 1))) / live;
    e.x = b.x = x + Math.cos(hazardAngle(a)) * go;
    e.y = b.y = y + Math.sin(hazardAngle(a)) * go;
    if (k + 1 >= live) b.dash = undefined;
    return true;
  }
  if (t < b.rest) {
    if ((e.x - b.x) ** 2 + (e.y - b.y) ** 2 <= SHOVED ** 2) {
      e.x = b.x;
      e.y = b.y;
    }
    b.x = e.x;
    b.y = e.y;
    return true;
  }
  if (t < b.next) return false;
  const boss = ENEMIES[e.type].boss === true;
  if (boss && world.threat.bossBy !== e.id && t - world.threat.bossAt < BOSS_STAGGER) return false;
  if (!ATTACKS[e.type]?.(world, e, b, target, dist)) return false;
  b.x = e.x;
  b.y = e.y;
  if (boss) {
    world.threat.bossBy = e.id;
    world.threat.bossAt = t;
  }
  return true;
}

/** 시전자를 잃은 구역 가운데 남기는 것: 이미 날아간 탄뿐이다 */
const launched = (h: Hazard, tick: number): boolean => h.kind === 'ball' && tick >= h.born + h.warn;

/**
 * 얼었다: 준비하던 공격을 거둔다 (이미 때리기 시작한 것은 그대로 간다. 달리던 중이면 몸이 멈췄으니 띠도 없앤다).
 * 다음 공격은 녹은 뒤 제 차례에 처음부터 한다. sim.ts 의 적 이동이 얼어 있는 동안 부른다
 */
export function interrupt(world: World, e: Enemy): void {
  const b = e.brain;
  if (!b || b.cold) return;
  b.cold = true;
  const id = b.dash?.id;
  b.dash = undefined;
  b.rest = Math.min(b.rest, world.tick);
  if (world.hazards.some((h) => h.by === e.id)) dropHazards(world, (h) => h.by === e.id && (h.id === id || world.tick < h.born + h.warn));
}

/** 웨이브 표와 따로 내는 적 (스택 트레이스, OOM). 웨이브의 스폰 바로 뒤에 부른다. 결전이 시작되면 더 나오지 않는다 */
export function spawnThreats(world: World, alive: readonly Player[], _dt: number): void {
  const minute = world.time / 60;
  if (world.time >= FINALE_TIME) return;
  for (const type of ['stack_trace', 'oom'] as const) {
    const s = THREATS[type];
    if (minute < s.from || world.tick % Math.round(s.every * TICK_RATE) !== 0 || world.enemies.length >= MAX_ENEMIES_ALL) continue;
    let n = 0;
    for (const e of world.enemies) if (e.type === type && e.hp > 0) n++;
    if (n < Math.min(s.most, 1 + minute / s.per)) spawnEnemy(world, type, alive[Math.floor(world.rng() * alive.length)]!);
  }
}

/**
 * 장애 알림 (12~28분): 누구의 공격도 아닌 폭발. 사람마다 따로 온다: 첫 원은 가는 쪽 앞, 나머지는 그 옆.
 * 한 틱에 놓는 수에 상한이 있어, 첫 원을 모두에게 놓은 다음 둘째, 셋째를 놓는다. active: 살아 있고 고르는 중이 아닌 사람
 */
export function tickAlerts(world: World, active: readonly Player[], dt: number): void {
  const minute = world.time / 60;
  if (minute < ALERT.from || minute >= ALERT.until || active.length === 0) return;
  const clock = world.threat;
  clock.alert -= dt;
  if (clock.alert > 0) return;
  clock.alert = ALERT.every * Math.max(ALERT.floor, 1 - (minute - ALERT.from) * ALERT.faster);
  const each = minute > ALERT.three ? 3 : minute > ALERT.two ? 2 : 1;
  const first = clock.alerts++;
  for (let i = 0; i < Math.min(each * active.length, ALERT.perTick); i++) {
    const p = active[(first + i) % active.length]!;
    const lead = i < active.length;
    const a = world.rng() * TAU;
    const d = lead ? 0 : 50 + world.rng() * 40;
    const at = ahead(p, lead ? 0.6 : 0);
    addHazard(world, { kind: 'blast', x: at.x + Math.cos(a) * d, y: at.y + Math.sin(a) * d, r: ALERT.r, warn: warnFor(ALERT.r), live: 1, power: ALERT.base + ALERT.perMinute * minute });
  }
}

/**
 * 구역 한 틱: 때리는 구역에 맞은 사람을 strongest 에 더한다 (닿은 피해와 함께 가장 센 것 하나만 맞는다: report.ts 의 strike).
 * 구역 하나는 한 사람을 한 번만 때린다 (웅덩이만 POOL_EVERY 마다). 무적이거나 방패로 막아도 맞은 것으로 친다: 탄은 거기서 사라진다.
 * 사람만 본다 (많아야 구역 80 × 사람 4). 졸개도 다치는 폭발만 터지는 틱에 적 목록을 한 번 훑는다
 */
export function runHazards(world: World, active: readonly Player[], strongest: Map<Player, Blow>): void {
  if (world.hazards.length === 0) return;
  const t = world.tick;
  // 시전자가 쓰러졌으면 (전면 장애에 휩쓸려 사라졌어도) 그 구역도 사라진다. 날아간 탄만 남는다
  const casters = new Set<number>();
  for (const e of world.enemies) if (e.brain && e.hp > 0) casters.add(e.id);
  const lost = (h: Hazard): boolean => h.by >= 0 && !casters.has(h.by) && !launched(h, t);
  if (world.hazards.some(lost)) dropHazards(world, lost);

  const spent = new Set<number>();
  for (const h of world.hazards) {
    const k = t - h.born - h.warn;
    if (k < 0 || k >= h.live) continue;
    for (const p of active) {
      if (h.hit?.has(p.id) || !hazardHits(h, t, p.x, p.y)) continue;
      strike(strongest, p, h.power, h.from, h.kind);
      if (h.kind !== 'pool') (h.hit ??= new Set()).add(p.id);
      if (h.kind === 'ball') {
        spent.add(h.id);
        break;
      }
    }
    if (k === 0 && h.mob > 0) burst(world, h);
  }
  if (spent.size > 0) dropHazards(world, (h) => spent.has(h.id));
  world.hazards = world.hazards.filter((h) => t < h.born + h.warn + h.live);
}

/** 적도 다치는 폭발이 터졌다: 안의 졸개를 때린다 (잡은 사람은 없다: 처치 수에 넣지 않고 경험치만 떨어진다). OOM 은 스스로도 사라진다 */
function burst(world: World, h: Hazard): void {
  for (const e of world.enemies) {
    if (e.hp <= 0 || ENEMIES[e.type].boss) continue;
    if (e.id === h.by) e.hp = 0;
    else if ((e.x - h.x) ** 2 + (e.y - h.y) ** 2 < (h.r + ENEMIES[e.type].r) ** 2) damage(world, e, h.mob, undefined);
  }
}

/** 한 대 맞은 뒤의 무적 시간(초): 처음 EARLY_TIME 초 동안은 길다 */
export const hitInvuln = (world: World): number => (world.time < EARLY_TIME ? EARLY_INVULN : INVULN_SECONDS);
/** 레벨업·결정을 고르거나 상자 창을 닫은 뒤의 무적 시간(초): 창에 가려져 있던 예고가 나오자마자 터지지 않게 */
export const pickInvuln = (): number => PICK_INVULN_SECONDS;
