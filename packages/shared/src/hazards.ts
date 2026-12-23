/**
 * 위험 구역(1.2.0): 적이 바닥에 예고하고 때리는 공격. 보스 일곱의 패턴, 새 버그 셋(스택 트레이스, OOM, goto 의 돌진), 장애 알림, 전면 장애가 모두 이것을 쓴다.
 *
 * 구역은 생길 때 모든 것이 정해지고 그 뒤로 바뀌지 않는다. 그래서 한 번만 보내면(스냅샷의 d) 서버의 판정, 화면의 그림, 봇이
 * 같은 순수 함수(hazardHits)로 같은 때 같은 자리를 안다. 자리와 방향의 난수는 보이는 난수(world.rng)를 쓴다: 결과가 바로 화면에 보인다.
 *
 * 뼈대: 모양(HazardShape, hazardHits, warnFor)과 놓기(addHazard)는 여기서 정했고, '1갈래' 라고 적힌 함수는 아직 아무 일도 하지 않는다
 * (부르는 자리는 모두 이어져 있다). 난수도 쓰지 않는다: 지금의 판은 1.1.1 과 똑같이 흘러간다
 */
import { INVULN_SECONDS, TICK_RATE } from './constants';
import type { EnemyId } from './content';
import type { Snapshot } from './protocol';
import type { Blow } from './report';
import type { Enemy, Player, World } from './sim';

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

/* ───────────── 1갈래가 채우는 곳 ───────────── */

/** 생각하는 적의 상태 (Enemy.brain). 보스와 새 버그만 가진다: 나머지는 예전처럼 걷기만 한다 */
export interface Brain {
  /** 다음 공격을 시작할 수 있는 틱, 이 틱까지는 멈춰 서 있다, 지금까지 공격한 횟수(패턴을 번갈아 쓴다) */
  next: number;
  rest: number;
  n: number;
  /** 돌진하는 중이면 그 띠의 구역 id 와 이어서 돌진한 횟수 */
  dash?: number;
  dashes: number;
}

/** 위험 구역을 놓는 시계들 (World.threat) */
export interface ThreatClock {
  /** 다음 장애 알림까지 남은 시간(초) */
  alert: number;
}
export const newThreatClock = (): ThreatClock => ({ alert: 0 });

/** 1갈래: 이 종류의 적이 나올 때 줄 생각. 걷기만 하는 적은 undefined (난수도 쓰지 않는다). sim.ts 의 spawnEnemy 가 부른다 */
export function brainFor(_world: World, _type: EnemyId): Brain | undefined {
  return undefined;
}

/**
 * 1갈래: 생각하는 적 한 마리의 차례. target 은 가장 가까운 사람, dist 는 그 거리.
 * true 를 돌려주면 이번 틱에는 걷지도 닿지도 않는다 (공격을 준비하거나 돌진하는 중. 자리는 이 함수가 옮긴다).
 * sim.ts 의 적 이동이 부른다: 얼어 있는 적과 한 방향으로만 가는 적(fixed)은 오지 않는다
 */
export function think(_world: World, _e: Enemy, _target: Player, _dist: number): boolean {
  return false;
}

/** 1갈래: 웨이브 표와 따로 내는 적 (스택 트레이스, OOM). 웨이브의 스폰 바로 뒤에 부른다. 적은 sim.ts 의 spawnEnemy 로 낸다 */
export function spawnThreats(_world: World, _alive: readonly Player[], _dt: number): void {}

/** 1갈래: 장애 알림 (12~28분. 사람마다 따로). 적 이동 뒤, runHazards 바로 앞에 부른다. active: 살아 있고 고르는 중이 아닌 사람 */
export function tickAlerts(_world: World, _active: readonly Player[], _dt: number): void {}

/**
 * 구역 한 틱: 때리는 구역에 맞은 사람을 strongest 에 더한다 (report.ts 의 strike 로: 닿은 피해와 함께 가장 센 것 하나만 맞는다).
 * 지금은 수명이 다한 것을 치우기만 한다.
 * 1갈래: 판정(hazardHits), 시전자가 쓰러지면 아직 안 터진 것 치우기(dropHazards), 졸개의 피해(mob)
 */
export function runHazards(world: World, _active: readonly Player[], _strongest: Map<Player, Blow>): void {
  if (world.hazards.length === 0) return;
  world.hazards = world.hazards.filter((h) => world.tick < h.born + h.warn + h.live);
}

/** 한 대 맞은 뒤의 무적 시간(초). 1갈래: 처음 EARLY_TIME 초 동안은 EARLY_INVULN */
export const hitInvuln = (_world: World): number => INVULN_SECONDS;
/** 레벨업·결정을 고른 뒤의 무적 시간(초). 1갈래: PICK_INVULN_SECONDS */
export const pickInvuln = (): number => INVULN_SECONDS;
