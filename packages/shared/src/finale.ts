/**
 * 최종 보스 '전면 장애'와 30:00 의 두 갈래 (1.2.0). 28:00 에 나타나 단계마다 다르게 때리고, 이기면 30:00 에 이긴 채로 판이 끝난다.
 * 못 이기면 예전처럼 월요일 아침이 온다 (적이 사라지고 MONDAY_GRACE 초 뒤. sim.ts 의 spawnEnemies).
 *
 * 무엇으로 때리는지는 hazards.ts 의 ATTACKS.outage 에 있다. 여기는 나타나기, 단계 바꾸기, 받는 피해의 상한, 원인, 쓰러진 뒤를 맡는다.
 * 이겼는지는 서버만 정한다: 화면이 이겼다고 말하는 메시지는 없다
 */
import { dropChest } from './combat';
import { DT, TICK_RATE } from './constants';
import { ENEMIES, STAGES, STAGE_TIME } from './content';
import { dropHazards } from './hazards';
import { pullGems, spawnEnemy, type Enemy, type Player, type World } from './sim';
import { curseOf } from './stats';

/** 결전의 상태 (World.finale). 쓰러뜨린 시각은 World.outageDown 에 있다 */
export interface FinaleState {
  /** 전면 장애가 나타난 시각(게임 시간, 초). 아직이면 null */
  at: number | null;
  /** 피해의 상한: 지금 세고 있는 1초(정수)와 그 1초에 깎은 체력. 방 전체에 하나다 */
  second: number;
  dealt: number;
  /** 다음 원인(필드 아이템 cause)을 놓기까지 남은 시간(초) */
  cause: number;
}
export const newFinale = (): FinaleState => ({ at: null, second: -1, dealt: 0, cause: 0 });

/** 지금 결전 중인지: 장애 알림(hazards.ts)과 티켓(ticket.ts)은 그동안 쉰다 */
export const inFinale = (world: World): boolean => world.finale.at !== null && world.outageDown === null;

/** 전면 장애가 나타나는 시각(게임 시간, 초). 이때부터 웨이브 표의 보스는 오지 않는다 */
export const FINALE_TIME = 28 * 60;
/**
 * 결전의 수치 (봇으로 맞춘 값).
 * - dist: 나타나는 거리(px). 다른 적(300 밖)보다 가깝다: 걸음이 느려서, 멀리서 나타나면 이름표가 뜨고도 한참 동안 보이지 않는다
 * - coop: 사람 하나가 늘 때마다 더해지는 체력의 몫 (그 사람의 레벨로 센다) / mobs: 싸우는 동안 졸개의 최소 수에 곱하는 값
 * - cap: 1초에 깎이는 최대 체력의 몫. 빌드의 화력 차이가 몇십 배라, 상한이 없으면 센 빌드에서는 단계를 보기도 전에 끝난다
 * - immune: 단계가 바뀔 때 다치지 않는 시간(초) / clear: 그때 졸개를 치우는 반경(px)
 * - cause: 원인 하나가 깎는 최대 체력의 몫. first 초 뒤 처음 놓이고, 주우면 every 초 뒤 다음. 사람에게서 dist(px)
 */
export const FINALE = { dist: 200, coop: 0.6, mobs: 0.4, cap: 0.025, immune: 1.5, clear: 150, cause: { hit: 0.12, first: 6, every: 10, dist: 140, stun: 1 } };
/** 원인을 주울 수 있는 거리(px): 보물상자처럼 직접 닿아야 한다 */
export const CAUSE_REACH = 16;
/** 원인에서 모두가 이만큼(px) 멀어지면 사람 곁에 다시 놓는다 (전면 장애도 이만큼 멀어지면 다시 데려온다: sim.ts 의 RECALL_DIST) */
const CAUSE_LEFT = 520;

/** 마지막 단계의 번호. 체력 2/3, 1/3 에서 바뀐다 */
const LAST_PHASE = 2;
/** 이 단계에서 깎을 수 있는 가장 낮은 체력: 다음 단계가 시작되는 체력. 마지막 단계는 0 */
const phaseFloor = (e: Enemy): number => (e.maxHp ?? e.hp) * (1 - ((e.phase ?? 0) + 1) / (LAST_PHASE + 1));
/** 단계의 경계에 닿았는지 (나눗셈의 오차만큼 넉넉히) */
const atFloor = (e: Enemy): boolean => (e.phase ?? 0) < LAST_PHASE && e.hp <= phaseFloor(e) + 1e-6 * (e.maxHp ?? 1);

const outageOf = (world: World): Enemy | undefined => world.enemies.find((e) => e.type === 'outage' && e.hp > 0);

/** 지금 웨이브가 싸우는 동안의 웨이브인지: 28:00 부터 전면 장애가 쓰러질 때까지 졸개를 덜 낸다 (sim.ts 의 spawnEnemies. 나타나는 틱에는 웨이브가 먼저 돈다) */
export const finaleWave = (world: World): boolean => world.time >= FINALE_TIME && world.outageDown === null;

/** 전면 장애가 부서지고 '롤백 성공' 띠가 뜨는 장면을 보여 주는 시간(초) */
export const WIN_SCENE_SECONDS = 3;
/**
 * 지금이 그 장면인지. 혼자 하는 판은 그동안 레벨업 창을 띄우지 않는다: 쓰러지는 순간 땅의 경험치가 모두 끌려와 창이 장면을 덮는다.
 * 함께 하는 판은 미루지 않는다 (고르는 동안에도 월드가 돌아, 미룬 만큼 늦게 세진다).
 * 30:00 에 걸리면 마지막 틱에 풀어 준다: 모아 둔 레벨이 결과와 기록에서 빠지지 않게
 */
export const inWinScene = (world: World): boolean =>
  world.solo && world.outageDown !== null && world.time < Math.min(world.outageDown + WIN_SCENE_SECONDS, STAGE_TIME - DT) - 1e-9;

/** 등장(28:00), 단계 바꾸기, 원인 놓기. 웨이브의 스폰과 spawnThreats 뒤에 부른다 */
export function tickFinale(world: World, alive: readonly Player[], dt: number): void {
  if (world.time < FINALE_TIME || world.time >= STAGE_TIME) return;
  if (world.finale.at === null) {
    appear(world, alive);
    return;
  }
  const boss = outageOf(world);
  if (!boss) return;
  if (atFloor(boss)) nextPhase(world, boss);
  tickCause(world, alive, dt);
}

/**
 * 전면 장애가 나타난다. 체력은 500 × 레벨 × 저주이고, 함께 하면 한 사람이 늘 때마다 그 사람 몫의 60%가 더해진다 (레벨이 같으면 0.4 + 0.6 × 사람 수 배).
 * 가장 센 사람을 기준으로 저마다의 몫을 더한다: 막 들어온 1레벨 때문에 약해지지도, 그 사람까지 센 것으로 치지도 않는다.
 * 스테이지의 체력 배율(지하실 1.2)은 다른 적처럼 곱하고, 결정(YOLO)의 배율은 곱하지 않는다
 */
function appear(world: World, alive: readonly Player[]): void {
  const p = alive[Math.floor(world.rng() * alive.length)]!;
  const a = world.rng() * Math.PI * 2;
  const e = spawnEnemy(world, 'outage', p, p.x + Math.cos(a) * FINALE.dist, p.y + Math.sin(a) * FINALE.dist);
  const each = alive.map((p) => p.level * curseOf(p));
  e.hp = e.maxHp = ENEMIES.outage.hp * STAGES[world.stage].hpMul * ((1 - FINALE.coop) * Math.max(...each) + FINALE.coop * each.reduce((a, b) => a + b, 0));
  e.phase = 0;
  // 언제나 다섯 칸: 가장 센 적의 상자가 보통 보스의 것과 같으면 싱겁다 (곧 판이 끝나므로 세지는 것은 거의 없다)
  e.chest = [3, 0, 0, 0];
  world.finale = { ...newFinale(), at: world.time, cause: FINALE.cause.first };
}

/** 다음 단계: 잠깐 다치지 않고, 제 구역을 거두고, 둘레의 졸개를 치운다. 새 단계의 첫 공격은 무적이 끝난 뒤에 온다 */
function nextPhase(world: World, boss: Enemy): void {
  const ticks = Math.round(FINALE.immune * TICK_RATE);
  boss.hp = phaseFloor(boss);
  boss.phase = (boss.phase ?? 0) + 1;
  boss.immune = world.tick + ticks - 1;
  if (boss.brain) Object.assign(boss.brain, { n: 0, next: world.tick + ticks, rest: world.tick + ticks, x: boss.x, y: boss.y });
  dropHazards(world, (h) => h.by === boss.id);
  world.enemies = world.enemies.filter((e) => ENEMIES[e.type].boss || (e.x - boss.x) ** 2 + (e.y - boss.y) ** 2 >= FINALE.clear ** 2);
}

/** 원인: 맵에 하나. 누군가의 둘레에 비밀 난수로 놓는다 (주우면 takeCause 가 다음 때를 정한다) */
function tickCause(world: World, alive: readonly Player[], dt: number): void {
  const old = world.items.findIndex((it) => it.kind === 'cause');
  if (old >= 0) {
    const it = world.items[old]!;
    if (alive.some((p) => (p.x - it.x) ** 2 + (p.y - it.y) ** 2 < CAUSE_LEFT ** 2)) return;
    world.items.splice(old, 1);
  } else {
    world.finale.cause -= dt;
    if (world.finale.cause > 1e-9) return;
  }
  const p = alive[Math.floor(world.secret() * alive.length)]!;
  const a = world.secret() * Math.PI * 2;
  world.items.push({ id: world.nextId++, kind: 'cause', x: p.x + Math.cos(a) * FINALE.cause.dist, y: p.y + Math.sin(a) * FINALE.cause.dist, ttl: Infinity });
}

/** 단계가 바뀌는 중인지: 이 동안에는 아무것도 깎지 못한다 */
const immune = (world: World, e: Enemy): boolean => (e.immune ?? -1) >= world.tick || atFloor(e);

/**
 * 전면 장애가 이번에 실제로 받을 피해 (1초의 상한, 단계가 바뀔 때의 무적, 단계의 경계를 넘지 않기). 0 이면 받지 않는다.
 * combat.ts 의 damage 가 전면 장애일 때만 부른다. 원인으로 깎는 것은 이 상한을 지나지 않는다 (takeCause 가 직접 깎는다)
 */
export function capOutage(world: World, e: Enemy, dmg: number): number {
  if (immune(world, e)) return 0;
  const f = world.finale;
  const second = Math.floor(world.tick / TICK_RATE);
  if (f.second !== second) {
    f.second = second;
    f.dealt = 0;
  }
  const room = (e.maxHp ?? e.hp) * FINALE.cap - f.dealt;
  const got = Math.max(0, Math.min(dmg, room, e.hp - Math.max(0, phaseFloor(e))));
  f.dealt += got;
  return got;
}

/**
 * 전면 장애가 쓰러졌다: 남은 적이 모두 사라지고(처치 수에 넣지 않는다. 다른 보스의 상자는 그 자리에 남긴다) 예고 공격도 모두 걷히고,
 * 땅의 경험치가 저마다 가까운 사람에게 끌려간다. 그 뒤 30:00 까지는 보통 웨이브다. combat.ts 의 damage 가 상자를 떨어뜨린 뒤 부른다
 */
export function outageFell(world: World, e: Enemy): void {
  world.outageDown = world.time;
  for (const o of world.enemies) {
    if (o === e || o.hp <= 0) continue;
    o.hp = 0;
    dropChest(world, o);
  }
  dropHazards(world, () => true);
  world.items = world.items.filter((it) => it.kind !== 'cause');
  const alive = [...world.players.values()].filter((p) => p.alive);
  const far = (p: Player, x: number, y: number): number => (p.x - x) ** 2 + (p.y - y) ** 2;
  for (const p of alive) pullGems(world, p, (g) => alive.every((q) => far(p, g.x, g.y) <= far(q, g.x, g.y)));
}

/** 지금 원인을 주울 수 있는지: 단계가 바뀌는 동안에는 줍지 않고 남겨 둔다 (헛되이 쓰지 않게) */
export function causeReady(world: World): boolean {
  const boss = outageOf(world);
  return boss !== undefined && !immune(world, boss);
}

/** 원인을 주웠다: 최대 체력의 12%를 깎고(단계의 경계와 마지막 1 은 남긴다) 전면 장애가 1초 멈춘다. 준비하던 공격도 거둔다 (hazards.ts 의 interrupt) */
export function takeCause(world: World, _p: Player): void {
  world.finale.cause = FINALE.cause.every;
  const boss = outageOf(world);
  if (!boss) return;
  const cut = Math.min((boss.maxHp ?? boss.hp) * FINALE.cause.hit, boss.hp - Math.max(1, phaseFloor(boss)));
  if (cut <= 0) return;
  boss.hp -= cut;
  boss.hit = true;
  boss.dmgTick = (boss.dmgTick ?? 0) + cut;
  boss.frozen = FINALE.cause.stun;
}

/**
 * 30:00 에 이긴 판을 끝낸다. 끝냈으면 true: 그 틱에는 더 아무 일도 하지 않는다 (시간이 정확히 1800초, 그 틱에 쓰러지는 일이 없다).
 * 시각을 막 올린 뒤에 부른다 (sim.ts 의 advance)
 */
export function endWon(world: World): boolean {
  if (world.outageDown === null || world.time < STAGE_TIME) return false;
  world.won = true;
  world.over = true;
  world.events.push({ type: 'over' });
  return true;
}
