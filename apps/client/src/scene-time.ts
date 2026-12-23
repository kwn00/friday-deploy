/**
 * 끝으로 가는 화면과 끝나는 장면의 시간표 (1.2.0): 새벽빛, 숫자 세기, 30:00 의 차례로 터지기, 이긴 장면, 쓰러지는 장면.
 * 그리는 것은 finale-scene.ts 와 death-scene.ts. 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다).
 * 시간은 모두 장면이 시작된 뒤의 ms 이고, 판의 시간만 초다
 */
import { ENEMIES, ENEMY_IDS, HAZARD_KINDS, STAGE_TIME, type HazardKind } from '@friday-deploy/shared';

const clamp = (v: number): number => Math.max(0, Math.min(1, v));
/** from 부터 ms 동안 0 → 1 */
const over = (t: number, from: number, ms: number): number => clamp((t - from) / ms);
const easeOut = (k: number): number => 1 - (1 - k) ** 3;

/* ───────────── 30분으로 가는 길 ───────────── */

/** 전면 장애가 나타나는 시각과, 그 10초 전의 알림 (초) */
export const OUTAGE_TIME = 28 * 60;
export const OUTAGE_NOTICE = OUTAGE_TIME - 10;
const DAWN_FROM = 25 * 60;
const DAWN_STEP = 0.03;
/** 한 단계 밝아지는 데 걸리는 시간 (초): 뚝 바뀌면 화면이 고장 난 것처럼 보인다 */
const DAWN_EASE = 8;

/** 바닥에 덮는 새벽빛의 진하기: 25분부터 1분마다 0.03 씩 다섯 단계 */
export function dawnAlpha(time: number): number {
  if (time < DAWN_FROM) return 0;
  const step = Math.min(4, Math.floor((time - DAWN_FROM) / 60));
  return DAWN_STEP * (step + clamp((time - DAWN_FROM - step * 60) / DAWN_EASE));
}

/** 29:50 부터 세는 큰 숫자: 10 → 1. 셀 때가 아니면 0 */
export function countdownOf(time: number): number {
  const left = STAGE_TIME - time;
  return left > 0 && left <= 10 ? Math.ceil(left) : 0;
}

/** 지난 장면과 이번 장면 사이에 at(초)을 지났는지. 오래 건너뛴 것(다시 붙음, 도중 합류)은 지난 일이라 알리지 않는다 */
export const crossed = (was: number, now: number, at: number): boolean => was < at && now >= at && now - was < 2;

/** 30:00 의 물결: 가까운 버그부터 거리 / 600 초 늦게 터진다 */
const CHAIN_SPEED = 600;
export const chainDelay = (dist: number): number => (dist / CHAIN_SPEED) * 1000;
/** 그때 내는 파편은 모두 더해 이만큼까지 */
export const CHAIN_PARTICLES = 150;

/** 30:00 의 흰 번쩍임(ms)과 흔들림 [논리 픽셀, ms] */
export const DEPLOY_FLASH = 80;
export const DEPLOY_SHAKE: [number, number] = [4, 500];

/* ───────────── 장면 공통 ───────────── */

/** 이만큼 지난 뒤부터 누르면 넘어간다: 막 싸우던 손가락이 장면을 넘겨 버리지 않게 */
export const SKIP_AFTER = 300;

/* ───────────── 이긴 장면 ───────────── */

export const WIN_MS = 4500;
export const WIN_CALM_MS = 1500;
/** 배포 기록 네 줄이 찍히는 때 */
const WIN_LOG = [1000, 1450, 1900, 2350] as const;

export interface WinFrame {
  /** 떠오르는 해와 아침빛 (0 → 1) */
  sun: number;
  /** 'DEPLOY SUCCEEDED' 가 나타났는지와 튀어나오는 정도 (1 이면 제 크기) */
  title: boolean;
  scale: number;
  /** 보이는 배포 기록의 줄 수 */
  lines: number;
  done: boolean;
}

export function winFrame(t: number, calm: boolean): WinFrame {
  if (calm) return { sun: over(t, 0, 400), title: true, scale: 1, lines: WIN_LOG.length, done: t >= WIN_CALM_MS };
  const pop = over(t, 260, 260);
  return {
    sun: easeOut(over(t, 500, 2600)),
    title: t >= 260,
    // 크게 나왔다가 제 크기로 떨어진다 (도장을 찍듯이)
    scale: 1 + 0.5 * (1 - easeOut(pop)),
    lines: WIN_LOG.filter((at) => t >= at).length,
    done: t >= WIN_MS,
  };
}

/** 이긴 장면의 배포 기록 (터미널처럼 한 줄씩) */
export function winLog(kills: number): string[] {
  return ['$ git push origin main --friday', `✓ 버그 ${kills.toLocaleString('ko-KR')}마리 해결`, '✓ 전면 장애 롤백 완료', '✓ 30:00 운영 서버에 배포됨'];
}

/* ───────────── 쓰러지는 장면 ───────────── */

export const DEATH_MS = 1500;
export const DEATH_CALM_MS = 600;
export const MONDAY_MS = 1000;
/** 처음 이만큼은 아무것도 움직이지 않는다 (맞은 순간이 보이게) */
export const DEATH_HOLD = 90;
export const DEATH_ZOOM = 1.8;
const TRACE_AT = [330, 460, 590, 760] as const;

export interface DeathFrame {
  zoom: number;
  /** 흑백의 정도 (0 → 1) */
  gray: number;
  /** 나를 쓰러뜨린 버그의 동그라미를 보일지 */
  mark: boolean;
  lines: number;
  /** 흰 빛 (월요일 아침에 쓰러진 판만) */
  white: number;
  done: boolean;
}

/** monday: 30분을 넘긴 판 (월요일 아침에 닿았다): 회색이 아니라 흰 빛 속으로 */
export function deathFrame(t: number, calm: boolean, monday: boolean): DeathFrame {
  if (monday) {
    const end = calm ? DEATH_CALM_MS : MONDAY_MS;
    return { zoom: 1, gray: 0, mark: false, lines: t >= (calm ? 0 : 350) ? 1 : 0, white: calm ? 0.8 * over(t, 0, 200) : easeOut(over(t, DEATH_HOLD, 500)), done: t >= end };
  }
  if (calm) return { zoom: 1, gray: 1, mark: true, lines: TRACE_AT.length, white: 0, done: t >= DEATH_CALM_MS };
  const k = easeOut(over(t, DEATH_HOLD, 360));
  return { zoom: 1 + (DEATH_ZOOM - 1) * k, gray: k, mark: t >= 300, lines: TRACE_AT.filter((at) => t >= at).length, white: 0, done: t >= DEATH_MS };
}

/** 공격 종류 → 스택 추적에 적는 함수 이름 */
const METHOD: Record<HazardKind, string> = { blast: 'explode', lane: 'charge', wave: 'broadcast', ball: 'shoot', sweep: 'scan', pool: 'leak' };

/** 서버가 알려 준 killer (모양을 믿지 않는다): [적 번호 | -1, 0 닿음 | 공격 종류 번호 + 1] */
export function killerOf(raw: unknown): { enemy: (typeof ENEMY_IDS)[number] | null; how: 'touch' | HazardKind } | null {
  if (!Array.isArray(raw) || !Number.isInteger(raw[0]) || !Number.isInteger(raw[1])) return null;
  const enemy = raw[0] === -1 ? null : ENEMY_IDS[raw[0] as number];
  const how = raw[1] === 0 ? 'touch' : HAZARD_KINDS[(raw[1] as number) - 1];
  if (enemy === undefined || how === undefined) return null;
  return { enemy, how };
}

const mmss = (time: number): string => `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(Math.floor(time % 60)).padStart(2, '0')}`;

/** 쓰러지는 장면의 네 줄. 줄 번호 자리에는 그 버그의 체력을 적는다 (머지 지옥은 150번째 줄) */
export function stackTrace(killer: unknown, time: number): string[] {
  const k = killerOf(killer);
  const at = !k
    ? 'at 알 수 없는 버그 (unknown.ts:1)'
    : k.enemy
      ? `at ${ENEMIES[k.enemy].name}.${k.how === 'touch' ? 'touch' : METHOD[k.how]} (${k.enemy}.ts:${Math.min(999, ENEMIES[k.enemy].hp)})`
      : `at 장애 알림.${k.how === 'touch' ? 'touch' : METHOD[k.how]} (alert.ts:503)`;
  return ['Segmentation fault (core dumped)', at, 'at 나.move (you.ts:1)', `uptime ${mmss(time)}`];
}
