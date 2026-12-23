/**
 * 쓰러진 동료 살리기 (1.2.0, 함께 하기): 묘비 곁에 동료가 서 있으면 게이지가 차고, 다 차면 그 자리에서 다시 일어난다.
 * 서버가 자리로만 판정한다 (새 메시지는 없다. 게이지는 스냅샷 p 줄의 맨 뒤 칸으로 간다).
 *
 * 뼈대: 수치와 부르는 자리만 있다. '3갈래' 라고 적힌 함수는 아직 아무 일도 하지 않는다 (게이지는 늘 0 이다)
 */
import type { Player, World } from './sim';

/** 묘비에서 이 거리(px) 안에 서 있으면 찬다 */
export const RAISE_RADIUS = 60;
/** 한 사람이 1초에 1, 한 사람 늘 때마다 이만큼 더 */
export const RAISE_EXTRA = 0.5;
/** 곁에 아무도 없으면 1초에 이만큼씩 준다 */
export const RAISE_DECAY = 0.5;
/** 필요한 시간(초): 처음 RAISE_BASE, 이번 판에서 팀이 살린 만큼 1초씩 늘어 RAISE_MAX 까지 */
export const RAISE_BASE = 3;
export const RAISE_MAX = 8;
/** 스냅샷에 싣는 게이지의 최대 (3비트) */
export const RAISE_STEPS = 7;

/** 지금 한 사람을 살리는 데 필요한 시간(초). 사람마다가 아니라 팀 전체로 센다: 나갔다 들어와 횟수를 되돌리지 못하게 */
export const raiseNeed = (world: World): number => Math.min(RAISE_MAX, RAISE_BASE + world.raised);

/** 스냅샷에 싣는 게이지 (0~7. 조금이라도 찼으면 1). 산 사람과 몸이 없는 사람은 0 */
export function raiseGauge(world: World, p: Player): number {
  if (p.alive || !p.body || p.lift <= 0) return 0;
  return Math.min(RAISE_STEPS, Math.ceil((p.lift / raiseNeed(world)) * RAISE_STEPS));
}

/**
 * 3갈래: 살리기 한 틱. 다 찼으면 sim.ts 의 standUp 으로 일으키고(체력·무적·밀어내기는 부활과 같다) world.raised 를 올린다.
 * 틱의 맨 끝(티켓 뒤)에 부른다. players: 방의 모든 사람 (관전만 하는 사람은 body 가 false)
 */
export function tickRaise(_world: World, _players: readonly Player[], _dt: number): void {}
