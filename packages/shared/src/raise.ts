/**
 * 쓰러진 동료 살리기 (1.2.0, 함께 하기): 묘비 곁에 동료가 서 있으면 게이지가 차고, 다 차면 그 자리에서 다시 일어난다.
 * 서버가 자리로만 판정한다 (새 메시지는 없다. 게이지는 스냅샷 p 줄의 맨 뒤 칸으로 간다).
 */
import { STAGE_TIME } from './content';
import { standUp, type Player, type World } from './sim';

/** 묘비에서 이 거리(px) 안에 서 있으면 찬다. 이 거리와 아래의 시간은 봇으로 맞췄다: 살리러 가는 팀이 가지 않는 팀보다 못 버티면 안 된다 (60px, 3~8초일 때는 그랬다) */
export const RAISE_RADIUS = 75;
/** 한 사람이 1초에 1, 한 사람 늘 때마다 이만큼 더 */
export const RAISE_EXTRA = 0.5;
/** 곁에 아무도 없으면 1초에 이만큼씩 준다 */
export const RAISE_DECAY = 0.5;
/** 필요한 시간(초): 처음 RAISE_BASE, 이번 판에서 팀이 살린 만큼 1초씩 늘어 RAISE_MAX 까지 */
export const RAISE_BASE = 2;
export const RAISE_MAX = 4;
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
 * 살리기 한 틱: 묘비마다 곁의 동료를 세어 게이지를 올리거나 내린다. 다 찼으면 sim.ts 의 standUp 으로 일으킨다 (체력·무적·밀어내기는 부활과 같다).
 * - 살리는 사람은 살아 있고 고르는 중이 아닌 사람이다. 무적이 아니다: 이번 틱에 쓰러졌으면 세지 않는다
 *   (그래서 마지막 한 사람이 살리다 쓰러지면, 게이지가 거의 찼더라도 판이 끝난다)
 * - 연결이 끊긴 사람의 묘비도 살릴 수 있다. 몸이 없는 사람(관전으로 합류)은 살릴 것이 없다
 * - 30분 뒤에는 꺼진다: 서로 살리며 월요일 아침을 끝없이 버티지 못하게
 * 틱의 맨 끝(티켓 뒤)에 부른다. players: 방의 모든 사람
 */
export function tickRaise(world: World, players: readonly Player[], dt: number): void {
  if (players.length < 2) return;
  const off = world.overtime || world.time >= STAGE_TIME;
  // 이 틱에 막 일어난 사람은 아직 남을 살리지 않는다 (차례에 따라 결과가 달라지지 않게)
  const helpers = off ? [] : players.filter((p) => p.alive && p.offers === null && p.opening <= 0);
  for (const p of players) {
    if (p.alive || !p.body) continue;
    if (off) {
      p.lift = 0;
      continue;
    }
    let n = 0;
    for (const q of helpers) if ((q.x - p.x) ** 2 + (q.y - p.y) ** 2 <= RAISE_RADIUS ** 2) n++;
    p.lift = Math.max(0, p.lift + (n > 0 ? 1 + (n - 1) * RAISE_EXTRA : -RAISE_DECAY) * dt);
    if (n === 0 || p.lift < raiseNeed(world) - 1e-9) continue;
    standUp(world, p);
    // 누워 있었으니 달리던 것은 처음부터 (스프린트·해커톤은 쉬지 않고 걸은 시간으로 세진다)
    p.moveTime = 0;
    world.raised++;
  }
}
