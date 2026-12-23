/**
 * 전투: 무기 23종과 진화한 무기 21종의 동작, 투사체·소환물, 바닥 영역, 피해와 처치.
 * 서버에서만 "진짜"로 돈다. 클라이언트에는 결과(위치, 영역, 피격 표시)만 스냅샷으로 간다.
 *
 * 0.1 CPU 서버를 위해: 적은 틱마다 공간 격자에 넣고, 투사체·영역·오라는 주변 칸의 적만 본다.
 */
import { DND_HEAL_PER_BURN, DND_HEAL_PER_SECOND, DT, ENEMY_VIEW_RADIUS, FREEZE_BEAM_WIDTH, GEM_PULL_SPEED, GRASS_CELL, GRASS_GROWTH, GRASS_STAGES, GRASS_STAGE_SECONDS, HACKATHON_BONUS_MAX, HACKATHON_BONUS_RATE, HACKATHON_WIDTH, HEAL_DROP_CHANCE, HEAL_DROP_COOLDOWN, MAX_CHESTS, MAX_FLASHES, MAX_GEMS, MAX_HEALS, MAX_SHOTS, MAX_ZONES, PLAYER_BASE_SPEED, SPRINT_BONUS_PER_LEVEL } from './constants';
import { adrKill, adrMods, paceCooldowns } from './adr';
import { ENEMIES, ENEMY_IDS, UPGRADES, WEAPON_IDS, weaponStats, type ChestOdds, type ShotKind, type WeaponDef, type WeaponId, type WeaponStats, type ZoneKind } from './content';
import { capOutage, outageFell } from './finale';
import { noteDealt, noteKill, type DealtId } from './report';
import type { Enemy, Gem, Player, Shot, World, Zone } from './sim';
import { areaMultOf, cooldownMultOf, durationMultOf, effectiveStats, luckOf, lv, maxHpOf, moveSpeedOf, speedMultOf } from './stats';

/** 적 정의를 지역 상수로 잡아 둔다 (모듈 경계 너머의 이름은 틱마다 수천 번 읽으면 그 자체로 무겁다) */
const EN = ENEMIES;

/* ───────────── 공간 격자 ───────────── */

const CELL = 48;
/**
 * 가장 큰 적의 반경: 주변 칸을 볼 때 이만큼 넉넉히 본다. 전면 장애(1.2.0)는 뺀다: 28분에 한 마리만 오는 큰 보스 때문에
 * 판 내내 칸을 더 넓게 볼 까닭이 없다. 격자에 전면 장애가 들어 있을 때만 그만큼 넓힌다 (Grid)
 */
const MAX_ENEMY_R = Math.max(...ENEMY_IDS.filter((id) => id !== 'outage').map((id) => EN[id].r));
/** 칸 (cx, cy) 의 이름: 16비트씩 붙인 정수 */
const cellKey = (cx: number, cy: number): number => (cx << 16) | (cy & 0xffff);
/** 칸을 담는 표의 한 변. 이만큼(1,536px) 떨어진 칸은 같은 자리를 나눠 쓴다 (이름을 견줘 가른다) */
const SLOTS = 32;
const slotOf = (cx: number, cy: number): number => (cx & (SLOTS - 1)) * SLOTS + (cy & (SLOTS - 1));

/**
 * 한 틱의 적을 칸마다 이어 둔 목록. 틱마다 두 번까지 새로 만들고 수백 번 찾으므로, Map 과 칸마다의 배열 대신 정수 배열 셋으로 잇는다 (서버 CPU).
 * 적의 번호는 enemies 의 자리 + 1 이고 0 은 끝이다. 한 칸 안에서는 enemies 의 차례대로 나온다
 */
export class Grid {
  /** 표의 자리마다 첫 적, 적마다 같은 자리의 다음 적, 적마다 든 칸의 이름 */
  private readonly head = new Int32Array(SLOTS * SLOTS);
  private readonly next: Int32Array;
  private readonly cell: Int32Array;
  private maxR = MAX_ENEMY_R;
  constructor(private readonly enemies: readonly Enemy[]) {
    this.next = new Int32Array(enemies.length + 1);
    this.cell = new Int32Array(enemies.length + 1);
    // 앞에 끼워 넣으므로 뒤의 적부터
    for (let i = enemies.length; i > 0; i--) {
      const e = enemies[i - 1]!;
      if (e.type === 'outage') this.maxR = EN.outage.r;
      const cx = Math.floor(e.x / CELL);
      const cy = Math.floor(e.y / CELL);
      const slot = slotOf(cx, cy);
      this.cell[i] = cellKey(cx, cy);
      this.next[i] = this.head[slot]!;
      this.head[slot] = i;
    }
  }
  /** (x, y) 에서 r 안쪽에 몸이 걸치는 살아 있는 적마다 fn. fn 이 true 를 돌려주면 멈춘다 */
  near(x: number, y: number, r: number, fn: (e: Enemy) => boolean | void): void {
    // 적의 반경(가장 큰 것)까지 넉넉히 본다
    const reach = r + this.maxR;
    const x0 = Math.floor((x - reach) / CELL);
    const x1 = Math.floor((x + reach) / CELL);
    const y0 = Math.floor((y - reach) / CELL);
    const y1 = Math.floor((y + reach) / CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const cell = cellKey(cx, cy);
        for (let i = this.head[slotOf(cx, cy)]!; i > 0; i = this.next[i]!) {
          if (this.cell[i] !== cell) continue;
          const e = this.enemies[i - 1]!;
          if (e.hp <= 0) continue;
          const rr = r + EN[e.type].r;
          if ((e.x - x) ** 2 + (e.y - y) ** 2 > rr * rr) continue;
          if (fn(e) === true) return;
        }
      }
    }
  }
  /**
   * (x, y) 에서 r 안쪽에 몸이 걸칠 수 있는 칸에 든 적마다 fn. 거리와 체력은 보지 않는다 (부르는 쪽이 거른다).
   * 적끼리 밀어내기처럼 거리보다 싼 조건으로 먼저 거를 수 있을 때 쓴다
   */
  candidates(x: number, y: number, r: number, fn: (e: Enemy) => void): void {
    const reach = r + this.maxR;
    const x0 = Math.floor((x - reach) / CELL);
    const x1 = Math.floor((x + reach) / CELL);
    const y0 = Math.floor((y - reach) / CELL);
    const y1 = Math.floor((y + reach) / CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const cell = cellKey(cx, cy);
        for (let i = this.head[slotOf(cx, cy)]!; i > 0; i = this.next[i]!) if (this.cell[i] === cell) fn(this.enemies[i - 1]!);
      }
    }
  }
  /** (x, y) 에서 maxDist 안의 가장 가까운 적 */
  nearest(x: number, y: number, maxDist: number): Enemy | null {
    let best: Enemy | null = null;
    let bd = Infinity;
    this.near(x, y, maxDist, (e) => {
      const d = (e.x - x) ** 2 + (e.y - y) ** 2;
      if (d < bd) {
        bd = d;
        best = e;
      }
    });
    return best;
  }
  /** (x, y) 에서 maxDist 안의 적 목록 */
  within(x: number, y: number, maxDist: number): Enemy[] {
    const out: Enemy[] = [];
    this.near(x, y, maxDist, (e) => void out.push(e));
    return out;
  }
}

/* ───────────── 시간 ───────────── */

/** 시간 비교의 오차 (소수 덧셈으로 쌓이는 아주 작은 값) */
const EPS = 1e-9;

/**
 * 쿨다운처럼 되풀이되는 타이머가 이번 틱에 끝났을 때, 다음 타이머로 넘길 몫 (-dt 보다 크고 0 이하).
 * 틱은 0.05초라 끝난 틱에 타이머를 st.cd 로 되돌리기만 하면 넘친 시간이 버려져 실제 간격이 0.05초 단위로 올림된다
 * (쿨다운 0.46초가 0.5초가 되어 기계식 키보드 1단계가 듣지 않았다). 넘친 몫을 다음 타이머에서 빼면 평균 간격이 st.cd 와 같다.
 * prev: 이번 틱을 빼기 전의 남은 값. 0 이하면 이미 끝나 기다리던 것(쏠 대상이 없었다)이거나 막 얻은 것이라 넘기지 않는다
 * (기다린 시간을 넘기면 다음 것을 몰아 쏜다). 넘기는 것은 한 틱보다 적다
 */
function spill(prev: number, dt: number): number {
  return prev > 0 ? Math.min(0, Math.max(-dt, prev - dt)) : 0;
}

/* ───────────── 피해 ───────────── */

/**
 * 같은 공격(key)이 같은 적을 너무 자주 때리지 않게 한다. every 초가 지나야 다시 맞힐 수 있다.
 * key: 투사체·영역은 자기 id, 오라·러버덕처럼 계속 붙어 있는 것은 (플레이어, 무기)로 만든 음수.
 * dt 를 주면 every 를 쿨다운처럼 다룬다 (방화벽: 쿨다운 = 같은 적을 다시 태우는 간격). 잠금이 이번 틱 안에서 풀렸으면
 * 풀린 시각부터 다시 재서 평균 간격이 every 와 같다 (틱 단위로 올림되지 않는다: spill 과 같은 규칙). 그보다 먼저 풀려
 * 기다렸으면(그동안 범위 밖이었다) 지금부터 잰다. 주지 않으면(투사체·영역·러버덕의 고정된 간격) 언제나 지금부터 잰다
 */
export function lock(e: Enemy, key: number, now: number, every: number, dt = 0): boolean {
  const map = (e.lock ??= new Map());
  const at = map.get(key);
  if (at !== undefined && at > now + (dt > 0 ? EPS : 0)) return false;
  map.set(key, dt > 0 && at !== undefined && at > now - dt + EPS ? at + every : now + every);
  if (map.size > 48) for (const [k, t] of map) if (t <= now) map.delete(k);
  return true;
}
const ownKey = (p: Player, w: WeaponId): number => -(p.id * 64 + WEAPON_IDS.indexOf(w) + 1);

/** 넉백이 이어지는 시간(초) (뱀서 Knockback: 120ms) */
const KB_TIME = 0.12;
/** 디버거의 중단점에 맞은 버그가 멈춰 있는 시간(초). 보스와 빙결 저항이 1 보다 큰 적은 멈추지 않는다 */
export const BREAKPOINT_FREEZE = 0.3;
/**
 * 얼어 있는 버그가 다른 무기에 더 다치는 배율 (1.2.0): 때리는 사람이 코드 프리즈나 절대 영도를 가지고 있을 때. 디버거로 멈춘 버그도 언 것이다.
 * 얼리는 무기만으로는 버그가 쓰러지지 않아서, 얼린 버그를 다른 무기로 깨뜨리는 재미를 준다.
 * 얼리는 무기 셋이 때릴 때는 붙지 않는다: 스스로 얼리고 스스로 더 세게 때리면 늘 붙는 피해가 된다
 */
export const SHATTER = { code_freeze: 1.3, absolute_zero: 1.6 } as const;
const shatterOf = (by: Player, w: WeaponId): number => {
  if (w === 'absolute_zero' || w === 'code_freeze' || w === 'debugger') return 1;
  return lv(by, 'absolute_zero') > 0 ? SHATTER.absolute_zero : lv(by, 'code_freeze') > 0 ? SHATTER.code_freeze : 1;
};

/**
 * 무기로 때린다: 치명타(운이 곱해진 확률), 피해, 넉백, 방화벽의 약화. 결과가 화면에 보이는 일이라 보이는 난수를 쓴다.
 * src: 회고에 적을 이름 (가비지 컬렉션의 물결은 패킷 플러딩처럼 때리지만 따로 센다)
 */
export function hit(world: World, e: Enemy, dmg: number, by: Player | undefined, w: WeaponId, src: DealtId = w): void {
  if (e.hp <= 0) return;
  const def = UPGRADES[w] as WeaponDef;
  const crit = def.crit !== undefined && by !== undefined && world.rng() < def.crit.chance * luckOf(by);
  if (crit) dmg *= def.crit!.mult;
  if (e.frozen > 0 && by !== undefined && src === w) dmg *= shatterOf(by, w);
  damage(world, e, dmg, by, crit, src);
  if (e.hp <= 0) return;
  const ed = EN[e.type];
  if ((w === 'firewall' || w === 'do_not_disturb') && !ed.debuffRes) {
    // 방화벽에 맞을 때마다 더 잘 밀리고(상한까지) 더 잘 언다 (뱀서 Garlic). 방해 금지 모드도 똑같이 한다 (더 세게 하지는 않는다)
    e.kbTaken = Math.min(ed.kbMax, e.kbTaken + 0.3);
    e.resFreeze = Math.max(0, e.resFreeze - 0.1);
  }
  // 디버거: 맞은 버그가 잠깐 멈춘다 (얼음과 같은 상태: 움직이지도 때리지도 못한다)
  if (w === 'debugger' && !ed.boss && e.resFreeze <= 1) e.frozen = Math.max(e.frozen, BREAKPOINT_FREEZE);
  const mult = def.kb * e.kbTaken;
  if (mult !== 0) {
    e.kbTime = KB_TIME;
    e.kbMult = mult;
  }
}

/** 피해를 준다. src: 무엇이 준 피해인지 (장애 회고가 무기마다 센다. 주인이 없거나 모르면 세지 않는다) */
export function damage(world: World, e: Enemy, dmg: number, by: Player | undefined, crit = false, src?: DealtId): void {
  if (e.hp <= 0 || dmg <= 0) return;
  // 전면 장애는 1초에 깎이는 양에 상한이 있고, 단계가 바뀌는 동안에는 다치지 않는다 (finale.ts)
  if (e.type === 'outage') {
    dmg = capOutage(world, e, dmg);
    if (dmg <= 0) return;
  }
  if (by && src !== undefined) noteDealt(by, src, Math.min(dmg, e.hp));
  e.hp -= dmg;
  e.hit = true;
  // 화면의 피해 숫자: 이번 틱에 입은 피해를 모은다 (판정과는 상관없다)
  e.dmgTick = (e.dmgTick ?? 0) + dmg;
  if (crit) e.critTick = true;
  if (e.hp > 0) return;
  world.fallen.push({ id: e.id, x: e.x, y: e.y, dmg: e.dmgTick, crit: e.critTick === true, tick: world.tick });
  if (by) {
    by.kills++;
    noteKill(world, by);
    adrKill(world, e, by);
  }
  const def = EN[e.type];
  if (def.xp > 0) dropGem(world, e.x, e.y, def.xp);
  // 보스는 보물상자를 떨어뜨린다 (끌려오지 않는다. 직접 닿아야 연다)
  dropChest(world, e);
  if (e.type === 'outage') outageFell(world, e);
  // 회복 아이템: 쿨다운이 끝났을 때 낮은 확률로
  // 드롭 여부는 비밀 난수로 정한다 (보이는 난수를 쓰면 시드를 아는 사람이 드롭을 미리 알고 처치 순서로 조종할 수 있다)
  if (!def.boss && world.healCd <= 0 && world.secret() < HEAL_DROP_CHANCE) {
    world.healCd = HEAL_DROP_COOLDOWN;
    if (world.heals.length >= MAX_HEALS) world.heals.shift();
    world.heals.push({ id: world.nextId++, x: e.x, y: e.y });
  }
}

/** 땅에 놓인 경험치 하나. 끌려올 때 쓰는 칸도 처음부터 둔다 (sim.ts 의 spawnEnemy 와 같은 까닭: 모두 같은 모양이어야 훑는 것이 빠르다) */
export const newGem = (world: World, x: number, y: number, v: number): Gem => ({ id: world.nextId++, x, y, v, to: undefined, sp: undefined, hold: undefined });

/**
 * 경험치를 떨어뜨린다. 땅에는 MAX_GEMS 개까지만 둔다 (스냅샷과 서버 계산이 커지지 않게).
 * 가득 차 있으면, 살아 있는 모두에게서 가장 멀리 있는 경험치 하나를 없애고 그 값을 새로 떨어지는 경험치에 더한다.
 * 그래서 적을 잡으면 언제나 그 자리에 경험치가 떨어지고, 경험치의 총량도 그대로다 (값이 커지면 색도 빨강이 된다).
 * 예전에는 넘친 경험치를 처음 넘친 자리의 빨간 경험치 하나에 모았는데(뱀서 규칙), 그 자리가 화면 밖이 되면
 * 적을 잡아도 경험치가 하나도 떨어지지 않는 것처럼 보였다. 끌려오는 중인 경험치는 없애지 않는다.
 */
function dropGem(world: World, x: number, y: number, v: number): void {
  if (world.gems.length >= MAX_GEMS) {
    const i = farthestGem(world);
    if (i >= 0) v += world.gems.splice(i, 1)[0]!.v;
    else if (!mergeHeld(world)) {
      // 모두 끌려오는 중이고 합칠 것도 없다 (거의 없는 일. 자석을 주운 직후처럼 모두 끌려오는 중이면 대개 mergeHeld 가 자리를 만든다): 새로 만들지 않고 하나에 더한다
      world.gems[0]!.v += v;
      return;
    }
  }
  world.gems.push(newGem(world, x, y, v));
}

/**
 * 땅이 가득한데 모두 끌려오는 중일 때: rm -rf node_modules 나 자석이 끌어 같은 주인을 기다리는 경험치 둘을 하나로 합쳐 자리를 만든다
 * (주인이 레벨업을 고르는 동안 오래 기다릴 수 있다: 그동안 동료가 잡은 적도 그 자리에 경험치를 떨어뜨리게).
 * 합친 값과 주인은 그대로라 아무것도 잃지 않는다. 합칠 것이 없으면 false
 */
function mergeHeld(world: World): boolean {
  const first = new Map<number, Gem>();
  for (let i = 0; i < world.gems.length; i++) {
    const g = world.gems[i]!;
    if (!g.hold || g.to === undefined) continue;
    const keep = first.get(g.to);
    if (!keep) {
      first.set(g.to, g);
      continue;
    }
    keep.v += g.v;
    world.gems.splice(i, 1);
    return true;
  }
  return false;
}

/** 살아 있는 사람 중 가장 가까운 사람과의 거리가 가장 먼 경험치의 위치 (끌려오는 중인 것은 빼고, 없으면 -1) */
function farthestGem(world: World): number {
  const alive = [...world.players.values()].filter((p) => p.alive);
  let best = -1;
  let far = -1;
  for (let i = 0; i < world.gems.length; i++) {
    const g = world.gems[i]!;
    if (g.to !== undefined) continue;
    let near = Infinity;
    for (const p of alive) near = Math.min(near, (g.x - p.x) ** 2 + (g.y - p.y) ** 2);
    if (near > far) {
      far = near;
      best = i;
    }
  }
  return best;
}

/** 경험치 없이 지운다 (git clean). 처치 수는 센다. 보스의 보물상자는 그 자리에 떨어진다 */
function erase(world: World, e: Enemy, by: Player, src: DealtId): void {
  if (e.hp <= 0) return;
  noteDealt(by, src, e.hp);
  e.hp = 0;
  by.kills++;
  noteKill(world, by);
  dropChest(world, e);
}

/** 보스가 있던 자리에 그 보스의 상자를 놓는다 (상자가 없는 적이면 아무 일도 없다) */
export function dropChest(world: World, e: Enemy): void {
  if (e.chest) putChest(world, e.x, e.y, e.chest, e.yolo);
}

/** 보물상자를 놓는다 (보스가 떨어뜨린 것, 티켓의 보상). 맵에 MAX_CHESTS 개까지: 넘으면 가장 오래된 것이 사라진다. yolo: 한 단계 좋은 상자 */
export function putChest(world: World, x: number, y: number, chest: ChestOdds, yolo = false): void {
  const chests = world.items.filter((it) => it.kind === 'chest');
  if (chests.length >= MAX_CHESTS) world.items.splice(world.items.indexOf(chests[0]!), 1);
  world.items.push({ id: world.nextId++, kind: 'chest', x, y, ttl: Infinity, chest, ...(yolo ? { yolo: true } : {}) });
}

/** 바닥 영역 하나를 놓는다. 가득 찼으면(MAX_ZONES, 보이기만 하는 것은 MAX_FLASHES) 놓지 않고 null */
export function addZone(world: World, z: Omit<Zone, 'id' | 'born' | 'w'> & { w?: WeaponId }): Zone | null {
  // 피해를 주는 영역과 보이기만 하는 영역은 따로 센다 (보이기만 하는 것이 웅덩이·발자국의 자리를 빼앗지 않게)
  const hurts = z.dmg > 0;
  let n = 0;
  // 이번 틱에 끝난 것(남은 시간 0: 날려 보낸 커밋 등)은 세지 않는다 (틱 끝에 빠진다)
  for (const other of world.zones) if (other.ttl > 0 && other.dmg > 0 === hurts) n++;
  if (n >= (hurts ? MAX_ZONES : MAX_FLASHES)) return null;
  const zone: Zone = {
    id: world.nextId++,
    kind: z.kind,
    w: z.w ?? 'console_log',
    owner: z.owner,
    x: z.x,
    y: z.y,
    r: z.r,
    aux: z.aux,
    ttl: z.ttl,
    dmg: z.dmg,
    every: z.every,
    born: world.tick,
    hit: z.hit,
    band: z.band,
    src: z.src,
  };
  world.zones.push(zone);
  return zone;
}

/** 보이기만 하는 짧은 영역 (피해는 만들 때 한 번에 준다) */
export function flash(world: World, p: Player, w: WeaponId, kind: ZoneKind, x: number, y: number, r: number, aux: number, ttl: number): void {
  addZone(world, { kind, w, owner: p.id, x, y, r, aux, ttl, dmg: 0, every: 0 });
}

/** 각도(라디안)를 영역의 aux 바이트(0~255)로 */
const angleByte = (a: number): number => Math.round((((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2) * 256) & 255;

/** 폭발: 반경 r 안의 적을 한 번에 때린다. aux 는 화면의 색 (0 주황, 1 청록: 24시간 모니터링) */
function blast(world: World, grid: Grid, p: Player, w: WeaponId, x: number, y: number, r: number, dmg: number, aux = 0): void {
  grid.near(x, y, r, (e) => hit(world, e, dmg, p, w));
  flash(world, p, w, 'blast', x, y, r, aux, 0.2);
}

/** 방향 (ax, ay) 로 길이 len, 폭 width 인 직사각형 안의 적에게 */
function strip(grid: Grid, x: number, y: number, ax: number, ay: number, len: number, width: number, fn: (e: Enemy) => void): void {
  const cx = x + (ax * len) / 2;
  const cy = y + (ay * len) / 2;
  grid.near(cx, cy, Math.hypot(len / 2, width / 2), (e) => {
    const rx = e.x - x;
    const ry = e.y - y;
    const along = rx * ax + ry * ay;
    const across = Math.abs(rx * -ay + ry * ax);
    const er = EN[e.type].r;
    if (along >= -er && along <= len + er && across <= width / 2 + er) fn(e);
  });
}

/* ───────────── 투사체 ───────────── */

interface ShotSpec {
  kind: ShotKind;
  /** 어느 무기의 것인지 (치명타·넉백) */
  w: WeaponId;
  x: number;
  y: number;
  ang: number;
  speed: number;
  ttl: number;
  dmg: number;
  pierce: number;
  r: number;
  /** 같은 적을 다시 맞힐 수 있는 간격(초). 0 이면 적마다 한 번만 */
  rehit?: number;
  /** 움직임 계산에 쓰는 기준 시간 (롤백: 이 시간의 절반에 되돌아서고, ttl 까지 계속 날아간다). 없으면 ttl */
  life?: number;
}

function fire(world: World, p: Player, s: ShotSpec): Shot | null {
  if (world.shots.length >= MAX_SHOTS) return null;
  const shot: Shot = {
    id: world.nextId++,
    kind: s.kind,
    w: s.w,
    owner: p.id,
    x: s.x,
    y: s.y,
    vx: Math.cos(s.ang) * s.speed,
    vy: Math.sin(s.ang) * s.speed,
    ttl: s.ttl,
    life: s.life ?? s.ttl,
    age: 0,
    dmg: s.dmg,
    pierce: s.pierce,
    r: s.r,
    rehit: s.rehit ?? 0,
    hit: new Set(),
    turn: 0,
    gen: undefined,
    split: undefined,
  };
  world.shots.push(shot);
  return shot;
}

/** 핑퐁이 튕기는 상자: 주인 기준 ± (화면 크기 정도) */
const BOUNCE_X = 190;
const BOUNCE_Y = 120;
/** 벽돌책의 중력 (px/s²) */
const GRAVITY = 420;
/** 고양이가 방향을 바꾸는 간격(초) */
const CAT_TURN = 0.6;
/** 무한 스크롤 띠의 높이 (px). 둠스크롤링(0.6.0)은 더 길다. 화면에 보내는 값은 4로 나눈 바이트라 1020 까지 */
const SCROLL_HEIGHT = 240;
const DOOMSCROLL_HEIGHT = 360;

export function updateShots(world: World, grid: Grid, dt: number): void {
  for (const s of world.shots) {
    const owner = world.players.get(s.owner);
    s.ttl -= dt;
    s.age += dt;
    // 롤백은 ttl 을 기준 시간(life)의 1.5배로 쏘므로, 나이는 ttl 이 아니라 쏜 뒤 지난 시간으로 센다.
    // (0.4.0 전에는 life - ttl 로 세어 처음부터 지속의 절반만큼 늦은 나이가 되었다: 처음 속도가 두 배이고,
    //  기준 시간이 다 지나서야 되돌아서서 화면 밖까지 날아갔다가 던진 자리로 돌아오지 못했다)
    const age = s.age;
    if (s.kind === 'book') s.vy += GRAVITY * dt;
    if (s.kind === 'rollback') {
      // 처음 방향 그대로, 속도가 줄다가 뒤집혀 돌아오고, 던진 자리를 지나 계속 날아간다 (뱀서 Cross)
      const k = Math.max(-1, 1 - (2 * age) / s.life);
      s.x += s.vx * k * dt;
      s.y += s.vy * k * dt;
    } else {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
    if ((s.kind === 'ping' || s.kind === 'socket') && owner) {
      if (Math.abs(s.x - owner.x) > BOUNCE_X && Math.sign(s.vx) === Math.sign(s.x - owner.x)) s.vx = -s.vx;
      if (Math.abs(s.y - owner.y) > BOUNCE_Y && Math.sign(s.vy) === Math.sign(s.y - owner.y)) s.vy = -s.vy;
    }
    if (s.kind === 'cat') {
      // 방향을 바꾸는 간격도 쿨다운처럼 넘친 몫을 넘긴다 (예전에는 0 과 비교해 소수 오차로 13틱 = 0.65초마다 바꿨다)
      const turn = s.turn;
      s.turn = turn - dt;
      if (s.turn <= EPS) {
        s.turn = CAT_TURN + spill(turn, dt);
        const a = world.rng() * Math.PI * 2;
        const sp = Math.hypot(s.vx, s.vy);
        s.vx = Math.cos(a) * sp;
        s.vy = Math.sin(a) * sp;
      }
    }
    if (s.ttl <= 0) continue;
    grid.near(s.x, s.y, s.r, (e) => {
      if (s.rehit > 0) {
        if (!lock(e, s.id, world.time, s.rehit)) return;
      } else {
        if (s.hit.has(e.id)) return;
        s.hit.add(e.id);
      }
      hit(world, e, s.dmg, owner, s.w);
      if (s.w === 'fork_bomb' && e.hp <= 0 && owner) fork(world, owner, s, e);
      if (s.pierce-- <= 0) {
        s.ttl = 0;
        return true;
      }
    });
  }
  world.shots = world.shots.filter((s) => s.ttl > 0);
}

/** 포크 폭탄의 스레드가 갈라지는 각도(rad, 40도)와 세대 수 */
const FORK_ANGLE = (40 * Math.PI) / 180;
const FORK_GENERATIONS = 2;

/**
 * 포크 폭탄 (1.2.0): 스레드가 버그를 잡으면 그 자리에서 좌우 40도로 둘로 갈라진다. 두 세대까지, 스레드 하나가 한 번만
 * (한 발이 많아야 1 + 2 + 4 발이 된다. 방의 투사체 상한 MAX_SHOTS 도 그대로 걸린다). 방금 잡은 자리에서 나가므로 그 버그의 옆을 노린다
 */
function fork(world: World, p: Player, s: Shot, e: Enemy): void {
  const gen = (s.gen ?? 0) + 1;
  if (s.split || gen > FORK_GENERATIONS) return;
  s.split = true;
  const ang = Math.atan2(s.vy, s.vx);
  const { pierce } = effectiveStats(p, 'fork_bomb');
  for (const side of [-FORK_ANGLE, FORK_ANGLE]) {
    const child = fire(world, p, { kind: s.kind, w: s.w, x: e.x, y: e.y, ang: ang + side, speed: Math.hypot(s.vx, s.vy), ttl: s.life, dmg: s.dmg, pierce, r: s.r });
    if (child) child.gen = gen;
  }
}

/* ───────────── 바닥 영역 ───────────── */

export function updateZones(world: World, grid: Grid, dt: number): void {
  for (const z of world.zones) {
    z.ttl -= dt;
    if (z.ttl <= 0 || z.dmg <= 0) continue;
    const owner = world.players.get(z.owner);
    if (z.kind === 'wave') {
      sweepWave(world, grid, z, owner, dt);
      continue;
    }
    // 잔디는 오래 자란 것일수록 세다
    const dmg = z.w === 'grass' ? z.dmg * grassMult(world, z) : z.dmg;
    const fn = (e: Enemy): void => {
      if (lock(e, z.id, world.time, z.every)) hit(world, e, dmg, owner, z.w);
    };
    // 세로 띠(무한 스크롤)는 직사각형, 나머지는 원
    if (z.kind === 'band') strip(grid, z.x, z.y - z.aux * 2, 0, 1, z.aux * 4, z.r, fn);
    else grid.near(z.x, z.y, z.r, fn);
  }
  world.zones = world.zones.filter((z) => z.ttl > 0);
}

/** 잔디가 자란 만큼의 피해 배율: 심은 때 1, GRASS_STAGE_SECONDS 마다 GRASS_GROWTH 씩 (GRASS_STAGES 단계까지) */
function grassMult(world: World, z: Zone): number {
  const stage = Math.min(GRASS_STAGES - 1, Math.floor(((world.tick - z.born) * DT + EPS) / GRASS_STAGE_SECONDS));
  return 1 + GRASS_GROWTH * stage;
}

/**
 * 물결의 앞이 한 틱 동안 지나간 거리의 안쪽에서 더 보는 여유(px): 고리 쪽으로 다가오는 빠른 버그가 두 틱 사이에 고리를 건너뛰지 않게.
 * 이웃한 두 틱의 띠는 여유 + 고리 두께 + 몸 지름만큼 겹쳐서, 한 틱에 그보다 적게 움직이는 적은 꼭 한 번 띠 안에 든다
 * (가장 작은 버그 떼 34px. 가장 빠른 적은 월요일 아침 21px, 버그 떼 12px)
 */
const WAVE_SLACK = 14;

/**
 * 패킷 플러딩의 물결 한 틱 (0.4.0). 생긴 자리에서 앞이 반경 r 까지 고르게 퍼진다.
 * 생긴 틱부터 k 번째 틱의 앞은 v × (k + 1) × dt 이고, v = r ÷ (퍼지는 시간). 퍼지는 시간 = 지난 시간 + 남은 시간 - 한 틱
 * (만들 때 남는 시간을 퍼지는 시간 + 한 틱으로 둔다: 마지막 틱에도 판정하도록). 화면(render.ts)도 같은 식으로 그린다.
 * 이번 틱에 지나간 띠 [앞 - 이동 거리 - 여유, 앞] 에 몸이 걸친 적을 물결마다 한 번만 맞힌다 (z.hit). 관통 제한이 없고 모든 방향이다.
 * 격자로 바깥 반경 안의 적만 본다 (함께 하기에서 다른 사람 둘레의 적은 보지 않는다)
 */
function sweepWave(world: World, grid: Grid, z: Zone, owner: Player | undefined, dt: number): void {
  const k = world.tick - z.born;
  const grow = (k + 1) * dt + z.ttl - DT;
  if (grow <= EPS) return;
  const v = z.r / grow;
  const passed = v * k * dt;
  // 이미 끝까지 퍼졌다 (남은 시간이 소수 오차로 0 을 조금 넘은 틱)
  if (passed >= z.r - EPS) return;
  const outer = Math.min(z.r, v * (k + 1) * dt);
  const inner = passed - WAVE_SLACK;
  const half = z.band ?? 0;
  const done = (z.hit ??= new Set<number>());
  grid.near(z.x, z.y, outer + half, (e) => {
    if (done.has(e.id)) return;
    // 안쪽: 몸의 바깥쪽 끝이 이번 틱의 띠보다 안이면 이미 지나간 것이다 (그때 맞았거나, 물결이 생긴 뒤에 안으로 들어온 적)
    const lo = inner - half - EN[e.type].r;
    if (lo > 0 && (e.x - z.x) ** 2 + (e.y - z.y) ** 2 < lo * lo) return;
    done.add(e.id);
    hit(world, e, z.dmg, owner, z.w, z.src);
  });
}

/* ───────────── 러버덕 · 소환물 ───────────── */

export interface DuckState {
  /** 지금 돌고 있는 수 (쉬는 중이면 0) */
  n: number;
  /** 반경(px, 정수)과 각속도(rad/s, 0.1 단위). 클라이언트가 같은 값으로 같은 자리에 그리도록 반올림해서 쓴다 */
  radius: number;
  speed: number;
}

/**
 * 스냅샷에 실을 수 있는 오리 수 (3비트). 7마리는 코드 리뷰뿐이다 (화면이 이것으로 구분한다: client 의 evolved-look.ts).
 * 러버덕은 git fork 까지 모으면 6마리이고, 결정(마이크로서비스, 사내 동물 정책)이 더 늘려도 6마리에서 멈춘다
 */
const DUCKS_MAX = 7;
export const RUBBER_DUCKS_MAX = 6;

export function duckState(p: Player): DuckState {
  const w = lv(p, 'code_review') > 0 ? 'code_review' : 'rubber_duck';
  if (lv(p, w) === 0 || !p.alive) return { n: 0, radius: 0, speed: 0 };
  const st = effectiveStats(p, w);
  return {
    // 코드 리뷰의 오리는 쉬지 않는다
    n: w === 'code_review' ? Math.min(DUCKS_MAX, st.amount) : p.duckOn > 0 ? Math.min(RUBBER_DUCKS_MAX, st.amount) : 0,
    radius: Math.min(255, Math.round(st.area)),
    speed: Math.min(25.5, Math.round(st.speed * 10) / 10),
  };
}

/**
 * i 번째 오리(총 n 마리)의 주인 기준 위치. 서버 판정과 클라이언트 그리기가 함께 쓴다.
 * 둘 이상이면 하나 걸러(홀수 번째) 궤도 반경의 절반에서 돈다: 궤도 안쪽, 몸에 붙은 적도 맞히게 (0.4.0)
 */
export function duckOffset(time: number, i: number, n: number, radius: number, speed: number): [number, number] {
  const a = time * speed + (i * Math.PI * 2) / n;
  const r = n >= 2 && i % 2 === 1 ? radius / 2 : radius;
  return [Math.cos(a) * r, Math.sin(a) * r];
}

/** 방화벽(방해 금지 모드) 반경 (px, 정수. 없으면 0) */
export function auraRadius(p: Player): number {
  const w = lv(p, 'do_not_disturb') > 0 ? 'do_not_disturb' : 'firewall';
  if (lv(p, w) === 0 || !p.alive) return 0;
  return Math.min(255, Math.round(effectiveStats(p, w).area));
}

/** 지금 방패를 주는 무기 (2단계 인증 또는 그 진화인 보안 키) */
export const shieldWeapon = (p: Player): 'two_factor' | 'security_key' => (lv(p, 'security_key') > 0 ? 'security_key' : 'two_factor');

/**
 * 보물상자에서 보안 키로 진화하는 순간: 방패를 바로 가득 채우고 쿨다운을 건다 (다 쓴 뒤에야 다시 채우기 시작한다).
 * 쿨다운을 0 으로 두면, 남아 있던 방패를 다 쓰는 순간 기다리지 않고 한 번 더 가득 찬다
 */
export function insertKey(p: Player): void {
  const st = effectiveStats(p, 'security_key');
  p.charges = Math.max(p.charges, st.amount);
  p.cd.security_key = st.cd;
}

/** 카나리아·부엉이가 도는 반경 (뱀서: 공격 범위는 폭탄 크기만 키우고 원의 크기는 그대로) */
const PET_ORBIT = 64;
/**
 * 24시간 모니터링의 감시 새가 도는 반경. 폭발 반경(72)보다 작아서 폭발이 늘 내 자리를 덮는다 (몸에 붙은 버그도 맞는다).
 * 닿는 거리는 56 + 72 = 128 이다. 듀얼 모니터는 폭탄만 키운다
 */
export const WATCH_ORBIT = 56;
/** 감시 새가 git fork 로 더 떨구는 폭탄의 간격: 지나온 자리를 따라 이만큼(rad)씩 뒤에 */
const WATCH_TRAIL = 0.5;

type Pet = 'canary' | 'night_owl' | 'monitoring';

/**
 * 소환물의 각도: 카나리아는 시계 방향, 부엉이는 그 반대편에서 반대 방향으로 돈다.
 * 24시간 모니터링의 감시 새는 시계 방향으로 돌고, 진화할 때 이어받은 카나리아의 각도(watchPhase)에서 시작한다.
 * 빠르기는 저마다의 무기 속도(CDN 으로 빨라진다)
 */
function petAngle(world: World, p: Player, w: Pet): number {
  const st = effectiveStats(p, w);
  if (w === 'monitoring') return world.time * st.speed + p.watchPhase;
  const dir = w === 'canary' ? 1 : -1;
  return dir * world.time * st.speed + (w === 'night_owl' ? Math.PI : 0);
}

/** 소환물의 자리: 카나리아·부엉이는 PET_ORBIT, 감시 새는 WATCH_ORBIT 를 돈다 */
export function petPosition(world: World, p: Player, w: Pet): [number, number] {
  const a = petAngle(world, p, w);
  const r = w === 'monitoring' ? WATCH_ORBIT : PET_ORBIT;
  return [p.x + Math.cos(a) * r, p.y + Math.sin(a) * r];
}

/**
 * 보물상자에서 24시간 모니터링으로 진화하는 순간: 감시 새가 재료였던 카나리아의 id 와 지금 각도를 이어받는다.
 * 재료를 칸에서 빼기 전에 부른다 (카나리아의 빠르기를 재야 한다).
 * 진화한 틱의 스냅샷부터 새가 실리고(그 틱의 무기는 이미 돌았다), 곧바로 레벨업을 고르느라 무기가 돌지 않는 동안에도 보인다.
 * 화면에서는 같은 새가 궤도만 PET_ORBIT 64 → WATCH_ORBIT 56 으로 한 번 안쪽으로 옮긴다
 */
export function hatchWatch(world: World, p: Player): void {
  const id = p.pets.canary;
  p.pets.monitoring = id ?? world.nextId++;
  if (id === undefined || lv(p, 'canary') === 0) {
    p.watchPhase = 0;
    return;
  }
  // 감시 새의 빠르기는 단계와 상관없이 기본값 × 패시브(CDN)다 (진화한 무기는 1단계뿐): 아직 칸에 없어도 같은 값
  p.watchPhase = petAngle(world, p, 'canary') - world.time * effectiveStats(p, 'monitoring').speed;
}

/* ───────────── 무기 ───────────── */

/** 무기가 겨누는 거리 */
const AIM = 200;
/**
 * CDN 으로 늘어난 겨누는 거리의 상한: 화면의 가장 먼 모서리(296px, client 의 view.ts). 화면에 보이지 않는 적을 겨누지 않게
 * (일반 적은 ENEMY_VIEW_RADIUS 304 안의 것만 화면에 보낸다)
 */
const AIM_MAX = 296;
/** 스스로 겨누는 투사체 무기(console.log·디버거·정규표현식·AI 에이전트·멀티스레드)의 겨누는 거리: CDN(속도 배율)만큼 멀리서 겨눈다 */
const aimOf = (p: Player, base = AIM): number => Math.min(AIM_MAX, base * speedMultOf(p));
/** 러버덕 한 마리의 판정 반경 (듀얼 모니터로 커진다) */
const DUCK_HIT_R = 10;

/** 이만큼 이상 기울여야 "달리는 중"으로 친다 (거의 0 인 입력으로 제자리에서 달리는 척하지 못하게) */
export const RUNNING = 0.3;

/** 커밋 히스토리가 움직이는 동안 커밋을 남기는 간격(초) (뱀서 Shadow Pinion 의 interval) */
const TRAIL_INTERVAL = 0.3;
/**
 * 한 사람이 땅에 남겨 둘 수 있는 커밋(발자국) 수. 넘으면 가장 오래된 것부터 지운다 (화면에도 지우라고 알린다).
 * 0.4.0 에 쿨다운 중에도 남기게 하자, 함께 하기에서 넷이 모두 커밋 히스토리에 기계식 키보드·git fork·keep-alive 를 모으면
 * 발자국만으로 방 전체의 영역 상한(MAX_ZONES 200)에 닿아 다른 무기(핫픽스·금요일 배포)의 영역이 생기지 않았다 (측정: 1분 중 10~15%의 틱).
 * 넷이 모두 30 개씩이어도 120 이라 다른 무기의 자리(금요일 배포 넷이 70 안팎)가 남는다.
 * 8단계 혼자는 12 개, git fork·keep-alive 를 모두 가져도 35 개 안팎이라 기계식 키보드·아메리카노까지 모은 빌드만 닿는다
 */
const TRAIL_MAX = 30;
/**
 * 잔디 심기(1.1.0)의 잔디 수: 발자국보다 오래 남고 세 줄로 심어서 한 사람에 45 개까지 둔다.
 * 다만 방의 잔디가 모두 GRASS_ROOM 개를 넘지 않게 사람 수로 나눈다: 넷이 모두 잔디여도 30 개씩 120 이라, 위와 같은 까닭으로 다른 무기의 자리가 남는다
 */
const GRASS_MAX = 45;
const GRASS_ROOM = 120;
/** 해커톤의 베기 줄 사이의 간격(px). 스프린트는 8 이고 한쪽은 위로, 한쪽은 아래로만 늘어선다 */
const HACKATHON_GAP = 12;

const rehitOf = (w: WeaponId): number => (UPGRADES[w] as WeaponDef).rehit ?? 0.5;

/**
 * 한 플레이어의 무기를 한 틱 돌린다.
 * 쿨다운이 끝난 무기는 쏜다. 겨눌 적이 없어 못 쏜 무기는 쿨다운을 다시 걸지 않고 다음 틱에 다시 본다.
 * 쿨다운이 틱 중간에 끝났으면 넘친 몫을 다음 쿨다운으로 넘겨, 평균 간격이 쿨다운과 같다 (spill).
 * 능력치(effectiveStats)는 쓸 때 구한다: 대개는 쿨다운만 도는 틱이라 쓰지 않는다 (서버 CPU)
 */
export function runWeapons(world: World, grid: Grid, p: Player, dt: number): void {
  paceCooldowns(p);
  const moving = Math.hypot(p.dx, p.dy) >= RUNNING;
  const stopped = !moving && p.moveTime > 0;
  p.moveTime = moving ? p.moveTime + dt : 0;

  for (const w of WEAPON_IDS) {
    if (lv(p, w) === 0) continue;

    // 쿨다운과 상관없이 계속 붙어 있는 것들
    if (w === 'firewall' || w === 'do_not_disturb') {
      const st = effectiveStats(p, w);
      // 쿨다운 = 같은 적을 다시 태우는 간격 (뱀서 Garlic). 밀어내지는 않고 약하게 만든다.
      // 다른 쿨다운처럼 틱 중간에 끝난 몫을 넘긴다 (dt 를 넘긴다)
      grid.near(p.x, p.y, st.area, (e) => {
        if (!lock(e, ownKey(p, w), world.time, st.cd, dt)) return;
        hit(world, e, st.dmg, p, w);
        if (w === 'do_not_disturb') p.calm = Math.min(DND_HEAL_PER_SECOND, p.calm + DND_HEAL_PER_BURN);
      });
      // 방해 금지 모드: 태운 만큼 모은 체력을 조금씩 준다. 모아 두는 양도 1초 몫까지라, 어느 1초를 재도 상한을 넘지 않는다
      if (p.calm > 0) {
        const heal = Math.min(p.calm, DND_HEAL_PER_SECOND * dt);
        p.calm -= heal;
        p.hp = Math.min(Math.max(p.hp, maxHpOf(p)), p.hp + heal);
      }
      continue;
    }
    if (w === 'rubber_duck' || w === 'code_review') {
      runDucks(world, grid, p, w, effectiveStats(p, w), dt);
      continue;
    }
    if (w === 'canary' || w === 'night_owl') {
      if (p.pets[w] === undefined) p.pets[w] = world.nextId++;
      runBirds(world, grid, p, w, effectiveStats(p, w), dt);
      continue;
    }
    if (w === 'monitoring') {
      runMonitoring(world, grid, p, effectiveStats(p, w), dt);
      continue;
    }
    // 2단계 인증: 이번 틱에 방패가 한 대를 막았으면 내 둘레(범위 48, 듀얼 모니터는 받지 않는다)의 버그를 때리고 밀쳐 낸다 (0.4.0).
    // 방패가 남아 있는 동안은 쿨다운이 돌지 않는다 (다 쓰면 다시 채우기 시작). 보안 키도 같은 규칙이다: 방패를 다 쓴 뒤에는
    // 언제나 쿨다운만큼 비어 있고, 쿨다운이 방패 하나의 무적보다 길어서 무적이 끊기지 않고 이어질 수 없다
    const shields = w === 'two_factor' || w === 'security_key';
    if (shields && p.parry) {
      p.parry = false;
      const st = effectiveStats(p, w);
      blast(world, grid, p, w, p.x, p.y, st.area, st.dmg);
    }
    if (shields && p.charges > 0) continue;
    // 커밋 히스토리: 쿨다운은 날리기만 막는다. 발자국은 쿨다운 중에도 남긴다 (0.4.0. 예전에는 날린 뒤 6초 동안 발자국이 끊겨 멈출수록 약했다)
    // 잔디 심기는 날리지 않는다: 심은 자리에서 계속 자란다
    if (w === 'commit_history' || w === 'grass') {
      runTrail(world, grid, p, w, effectiveStats(p, w), dt, moving, stopped);
      continue;
    }

    const prev = p.cd[w] ?? 0;
    const cd = prev - dt;
    if (cd > EPS) {
      p.cd[w] = cd;
      continue;
    }
    const st = effectiveStats(p, w);
    // 이번 틱에 쿨다운이 끝나 쐈으면 넘친 몫을 다음 쿨다운에서 뺀다 (평균 간격이 st.cd). 쏠 것이 없으면 0 에 머물러 기다리고,
    // 기다리다 쏘면 다음은 온전한 st.cd 다 (몰아 쏘지 않는다).
    // 2단계 인증은 넘기지 않는다: 다시 채운 뒤에는 방패를 다 쓸 때까지 쿨다운이 멈춰 있어, 다음 쿨다운이 이어서 시작하지 않는다
    if (useWeapon(world, grid, p, w, st)) p.cd[w] = st.cd + (shields ? 0 : spill(prev, dt));
    else p.cd[w] = 0;
  }
}

function runDucks(world: World, grid: Grid, p: Player, w: 'rubber_duck' | 'code_review', st: WeaponStats, dt: number): void {
  if (w === 'rubber_duck') {
    // 뱀서 King Bible: (쿨다운 + 단계의 지속 시간) × 쿨다운 배율마다 새로 켜지고, 켜지면 지속 시간 × keep-alive 배율 동안 돈다.
    // keep-alive 로 켜져 있는 시간이 주기보다 길어지면 계속 돈다.
    // 주기는 쿨다운처럼 넘친 몫을 넘긴다. 도는 시간은 켜진 틱부터 잰다 (주기가 다시 켜 주므로 올림이 쌓이지 않는다)
    const levelDur = weaponStats('rubber_duck', lv(p, 'rubber_duck')).dur;
    if (p.duckOn > 0) p.duckOn = Math.max(0, p.duckOn - dt);
    const prev = p.cd.rubber_duck ?? 0;
    const cd = prev - dt;
    if (cd <= EPS) {
      p.cd.rubber_duck = (weaponStats('rubber_duck', lv(p, 'rubber_duck')).cd + levelDur) * cooldownMultOf(p) * adrMods(p, 'rubber_duck').cd + spill(prev, dt);
      p.duckOn = Math.max(p.duckOn, levelDur * durationMultOf(p));
    } else p.cd.rubber_duck = cd;
  }
  // 코드 리뷰(1.1.0)는 켜고 끄는 때가 없다: 진화한 순간부터 쉬지 않고 돈다
  const ds = duckState(p);
  // 오리 크기도 듀얼 모니터로 커진다 (0.4.0: 6 → 10)
  const hitR = DUCK_HIT_R * areaMultOf(p);
  // 같은 적을 다시 때리는 간격: 러버덕은 1.7초로 정해져 있고 (뱀서 King Bible 의 hitbox delay), 코드 리뷰는 쿨다운이다 (방화벽처럼. 쉬는 시간이 없다)
  const every = w === 'code_review' ? st.cd : rehitOf(w);
  for (let i = 0; i < ds.n; i++) {
    const [ox, oy] = duckOffset(world.time, i, ds.n, ds.radius, ds.speed);
    grid.near(p.x + ox, p.y + oy, hitR, (e) => {
      // 오리마다 따로
      if (lock(e, ownKey(p, w) - i * 4096, world.time, every)) hit(world, e, st.dmg, p, w);
    });
  }
}

/**
 * 카나리아·부엉이 (뱀서 Peachone·Ebony Wings): 지속 시간(4초) 동안 쿨다운마다 폭탄 한 묶음(개수만큼)을 떨어뜨리고,
 * 그다음 쿨다운만큼 쉰다. 폭탄 간격·켜져 있는 시간·쉬는 시간 모두 끝난 틱에 넘친 몫을 다음 것으로 넘긴다
 * (평균 주기가 지속 + 쿨다운과 같다)
 */
function runBirds(world: World, grid: Grid, p: Player, w: 'canary' | 'night_owl', st: WeaponStats, dt: number): void {
  // 시간은 소수 덧셈이라 오차가 쌓인다 (4.0 - 0.05 × 80 = 5.8e-15): 아주 작은 값은 0 으로 본다
  const on = p.on[w] ?? 0;
  if (on > EPS) {
    const prev = p.cd[w] ?? 0;
    const cd = prev - dt;
    if (cd <= EPS) {
      p.cd[w] = st.cd + spill(prev, dt);
      useWeapon(world, grid, p, w, st);
    } else p.cd[w] = cd;
    if (on - dt <= EPS) {
      p.on[w] = 0;
      p.cd[w] = st.cd + spill(on, dt); // 쉬는 시간
    } else p.on[w] = on - dt;
    return;
  }
  const prev = p.cd[w] ?? 0;
  const cd = prev - dt;
  if (cd > EPS) {
    p.cd[w] = cd;
    return;
  }
  p.on[w] = st.dur + spill(prev, dt);
  p.cd[w] = 0;
}

/**
 * 24시간 모니터링 (카나리아 + 부엉이, 0.4.0): 감시 새 한 마리가 쉬지 않고 돌며 쿨다운마다 자기 자리에 큰 폭탄 하나를 떨군다.
 * 개수가 늘면(git fork) 지나온 자리에도 WATCH_TRAIL 간격으로 하나씩 더 떨궈 꼬리처럼 넓어진다.
 * 새의 id 와 처음 각도는 보물상자에서 진화하는 순간 카나리아에게서 이어받는다 (hatchWatch). 상자를 거치지 않고 가진 경우에는 여기서 정한다
 */
function runMonitoring(world: World, grid: Grid, p: Player, st: WeaponStats, dt: number): void {
  if (p.pets.monitoring === undefined) p.pets.monitoring = p.pets.canary ?? world.nextId++;
  const prev = p.cd.monitoring ?? 0;
  const cd = prev - dt;
  if (cd > EPS) {
    p.cd.monitoring = cd;
    return;
  }
  p.cd.monitoring = st.cd + spill(prev, dt);
  const n = Math.max(1, Math.round(st.amount));
  const a = world.time * st.speed + p.watchPhase;
  for (let i = 0; i < n; i++) {
    const b = a - i * WATCH_TRAIL;
    blast(world, grid, p, 'monitoring', p.x + Math.cos(b) * WATCH_ORBIT, p.y + Math.sin(b) * WATCH_ORBIT, st.area, st.dmg, 1);
  }
}

/** 카나리아·부엉이 한 마리가 자기 자리 둘레에 폭탄을 개수만큼 떨어뜨린다 (첫 발은 바로 아래) */
function dropBombs(world: World, grid: Grid, p: Player, w: WeaponId, [bx, by]: [number, number], st: WeaponStats): void {
  const n = Math.max(1, Math.round(st.amount));
  for (let i = 0; i < n; i++) {
    const a = world.rng() * Math.PI * 2;
    const d = i === 0 ? 0 : world.rng() * 18;
    blast(world, grid, p, w, bx + Math.cos(a) * d, by + Math.sin(a) * d, st.area, st.dmg);
  }
}

/**
 * 커밋 히스토리 한 틱.
 * - 멈추는 순간, 쿨다운이 끝나 있으면 남아 있는 커밋을 바라보는 쪽으로 한꺼번에 날리고 쿨다운을 건다 (쿨다운 중이면 날리지 않고 발자국은 남는다)
 * - 움직이는 동안 0.3초 × 쿨다운 배율 ÷ 이동 속도 배율마다 발자국을 남긴다. 쿨다운 중에도 남긴다
 *   (뱀서 Shadow Pinion: 움직이는 동안 생기고, 이동 속도가 빠를수록 자주 생긴다. 간격 0.3초는 위키의 interval).
 *   멈춰 있는 동안은 간격이 흐르지 않는다. 간격도 쿨다운처럼 넘친 몫을 넘긴다
 * - 잔디 심기(1.1.0)도 걷는 동안 같은 간격으로 심는다. 다만 멈춰도 날리지 않는다 (심은 자리에서 자란다)
 */
function runTrail(world: World, grid: Grid, p: Player, w: 'commit_history' | 'grass', st: WeaponStats, dt: number, moving: boolean, stopped: boolean): void {
  if (w === 'commit_history') {
    const cd = (p.cd[w] ?? 0) - dt;
    p.cd[w] = cd > EPS ? cd : 0;
    if (stopped && p.cd[w] === 0) {
      launchTrail(world, p, st);
      return;
    }
  }
  if (!moving) return;
  const before = p.on[w] ?? 0;
  const spawn = before - dt;
  if (spawn > EPS) {
    p.on[w] = spawn;
    return;
  }
  // 잔디는 쿨다운이 곧 심는 간격이다 (날리지 않으므로)
  const every = w === 'grass' ? st.cd : TRAIL_INTERVAL * cooldownMultOf(p) * adrMods(p, w).cd;
  p.on[w] = every / (moveSpeedOf(p) / PLAYER_BASE_SPEED) + spill(before, dt);
  useWeapon(world, grid, p, w, st);
}

/** 커밋 히스토리: 남아 있는 내 커밋을 바라보는 쪽으로 날린다. 오래 남아 있던 것일수록 세다 (피해 × (1 + 남아 있던 초)) */
function launchTrail(world: World, p: Player, st: WeaponStats): void {
  const ang = Math.atan2(p.fy, p.fx);
  let launched = 0;
  for (const z of world.zones) {
    if (z.owner !== p.id || z.kind !== 'trail' || z.ttl <= 0) continue;
    launched++;
    const age = (world.tick - z.born) / 20;
    fire(world, p, { kind: 'drill', w: 'commit_history', x: z.x, y: z.y, ang, speed: 260, ttl: 0.6 * areaMultOf(p), dmg: st.dmg * (1 + age), pierce: 999, r: st.area });
    // 땅의 커밋은 날아갔으니 화면에서도 지우게 알린다
    z.ttl = 0;
    world.gone.push({ id: z.id, tick: world.tick });
  }
  if (launched === 0) return;
  p.cd.commit_history = st.cd;
  p.trailX = Number.NaN;
  p.trailY = Number.NaN;
}

/** 한 사람의 발자국(잔디)이 max 개만 남게 가장 오래된 것부터 지운다 (영역은 생긴 순서대로 쌓여 있다). 화면에도 지우라고 알린다 */
function trimTrail(world: World, p: Player, max: number): void {
  let mine = 0;
  for (const z of world.zones) if (z.owner === p.id && z.kind === 'trail' && z.ttl > 0) mine++;
  for (let k = 0; k < world.zones.length && mine > max; k++) {
    const z = world.zones[k]!;
    if (z.owner !== p.id || z.kind !== 'trail' || z.ttl <= 0) continue;
    z.ttl = 0;
    world.gone.push({ id: z.id, tick: world.tick });
    mine--;
  }
}

/** 무작위 적 하나 (보이는 난수) */
function randomTarget(world: World, grid: Grid, p: Player, r: number): Enemy | null {
  const near = grid.within(p.x, p.y, r);
  return near.length > 0 ? near[Math.floor(world.rng() * near.length)]! : null;
}

/** 쐈으면 true (겨눌 것이 없으면 false) */
function useWeapon(world: World, grid: Grid, p: Player, w: WeaponId, st: WeaponStats): boolean {
  const n = Math.max(1, Math.round(st.amount));
  switch (w) {
    case 'console_log':
    case 'debugger': {
      // 뱀서 Magic Wand: 가장 가까운 적에게 차례로 쏜다. 앞의 탄이 잡을 적을 빼고 다음으로 가까운 적을 겨눈다
      // (위키의 0.1초 간격은 없이 한 번에 쏘되, 겨누는 순서로 같은 효과를 낸다). 디버거는 중단점을 쏜다 (맞은 버그가 멈춘다: hit)
      const near = grid.within(p.x, p.y, aimOf(p));
      if (near.length === 0) return false;
      near.sort((a, b) => (a.x - p.x) ** 2 + (a.y - p.y) ** 2 - ((b.x - p.x) ** 2 + (b.y - p.y) ** 2));
      const kind = w === 'debugger' ? 'breakpoint' : 'log';
      for (let i = 0; i < n; i++) {
        const t = near[i % near.length]!;
        fire(world, p, { kind, w, x: p.x, y: p.y, ang: Math.atan2(t.y - p.y, t.x - p.x), speed: st.speed, ttl: st.dur, dmg: st.dmg, pierce: st.pierce, r: st.area });
      }
      return true;
    }
    case 'regex':
    case 'grep_r': {
      // 가장 가까운 버그 쪽으로 나란히 (0.4.0. 겨눌 것이 없으면 바라보는 쪽으로: 예전처럼 쿨다운마다 쏜다).
      // grep -r 도 같은 갈래와 그림이다 (더 자주, 더 많이, 더 멀리)
      const t = grid.nearest(p.x, p.y, aimOf(p));
      const ang = t ? Math.atan2(t.y - p.y, t.x - p.x) : Math.atan2(p.fy, p.fx);
      const ux = Math.cos(ang);
      const uy = Math.sin(ang);
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * 6;
        fire(world, p, { kind: 'regex', w, x: p.x - uy * off, y: p.y + ux * off, ang, speed: st.speed, ttl: st.dur, dmg: st.dmg, pierce: st.pierce, r: st.area });
      }
      return true;
    }
    case 'ai_agent':
    case 'agi': {
      // 무작위 적 하나에게 여러 발을 부채꼴로 (뱀서 Fire Wand). AGI 도 같은 갈래와 그림이다 (크고 느린 답이 여럿 꿰뚫는다)
      const t = randomTarget(world, grid, p, aimOf(p, AIM * 1.1));
      if (!t) return false;
      const base = Math.atan2(t.y - p.y, t.x - p.x);
      // 부채꼴 0.05rad (0.4.0: 0.12 는 100px 너머에서 옆 두 발이 작은 적을 빗나갔다)
      for (let i = 0; i < n; i++) {
        fire(world, p, { kind: 'ai', w, x: p.x, y: p.y, ang: base + (i - (n - 1) / 2) * 0.05, speed: st.speed, ttl: st.dur, dmg: st.dmg, pierce: st.pierce, r: st.area });
      }
      return true;
    }
    case 'ctrl_x':
    case 'copy_paste': {
      // 좌우로만 자른다: 첫 번째는 바라보는 쪽, 두 번째는 반대쪽, 그다음은 조금씩 위아래로 비켜서
      for (let i = 0; i < n; i++) {
        const side = i % 2 === 0 ? p.face : -p.face;
        const y = p.y + Math.floor(i / 2) * (i % 4 < 2 ? -12 : 12);
        strip(grid, p.x, y, side, 0, st.area, st.area * 0.4, (e) => hit(world, e, st.dmg, p, w));
        flash(world, p, w, 'slash', p.x + (side * st.area) / 2, y, st.area, angleByte(side > 0 ? 0 : Math.PI), st.dur);
      }
      return true;
    }
    case 'brick_book':
    case 'taocp': {
      for (let i = 0; i < n; i++) {
        const vx = (world.rng() * 2 - 1) * 70;
        const shot = fire(world, p, { kind: 'book', w, x: p.x, y: p.y, ang: -Math.PI / 2, speed: st.speed, ttl: st.dur, dmg: st.dmg, pierce: st.pierce, r: st.area });
        if (shot) shot.vx = vx;
      }
      return true;
    }
    case 'rollback':
    case 'git_reset': {
      // 실제로 날아가는 거리(속도 × 지속 / 4) 안의 적만 겨눈다. 돌아온 뒤에도 지속의 절반만큼 더 날아간다.
      // git reset --hard 도 같은 갈래와 그림이다 (치명타는 hit 이 무기 정의로 굴린다)
      const t = grid.nearest(p.x, p.y, (st.speed * st.dur) / 4 + 10);
      const base = t ? Math.atan2(t.y - p.y, t.x - p.x) : Math.atan2(p.fy, p.fx);
      for (let i = 0; i < n; i++) {
        fire(world, p, { kind: 'rollback', w, x: p.x, y: p.y, ang: base + (i - (n - 1) / 2) * 0.35, speed: st.speed, ttl: st.dur * 1.5, life: st.dur, dmg: st.dmg, pierce: 999, r: st.area, rehit: rehitOf(w) });
      }
      return true;
    }
    case 'hotfix': {
      const near = grid.within(p.x, p.y, AIM);
      for (let i = 0; i < n; i++) {
        let x: number;
        let y: number;
        if (near.length > 0) {
          const t = near[Math.floor(world.rng() * near.length)]!;
          x = t.x;
          y = t.y;
        } else {
          const a = world.rng() * Math.PI * 2;
          const d = 40 + world.rng() * 80;
          x = p.x + Math.cos(a) * d;
          y = p.y + Math.sin(a) * d;
        }
        addZone(world, { kind: 'pool', w, owner: p.id, x, y, r: st.area, aux: 0, ttl: st.dur, dmg: st.dmg, every: rehitOf(w) });
      }
      return true;
    }
    case 'friday_deploy': {
      // 첫 불은 내 발밑에, 나머지는 가까운 버그들 자리에 (없으면 내 둘레 아무 데나). 같은 적을 0.5초에 한 번 태운다
      const near = grid.within(p.x, p.y, AIM);
      for (let i = 0; i < n; i++) {
        let x = p.x;
        let y = p.y;
        if (i > 0 && near.length > 0) {
          const t = near[Math.floor(world.rng() * near.length)]!;
          x = t.x;
          y = t.y;
        } else if (i > 0) {
          const a = world.rng() * Math.PI * 2;
          const d = 40 + world.rng() * 80;
          x = p.x + Math.cos(a) * d;
          y = p.y + Math.sin(a) * d;
        }
        addZone(world, { kind: 'fire', w, owner: p.id, x, y, r: st.area, aux: 0, ttl: st.dur, dmg: st.dmg, every: rehitOf(w) });
      }
      return true;
    }
    case 'ping_pong':
    case 'websocket': {
      // 웹소켓은 지속(keep-alive 를 가지고 있으면 4.4초 이상)이 쿨다운(4초)보다 길어서 공이 끊이지 않는다
      const kind = w === 'websocket' ? 'socket' : 'ping';
      for (let i = 0; i < n; i++) {
        fire(world, p, { kind, w, x: p.x, y: p.y, ang: world.rng() * Math.PI * 2, speed: st.speed, ttl: st.dur, dmg: st.dmg, pierce: 999, r: st.area, rehit: rehitOf(w) });
      }
      return true;
    }
    case 'hot_reload':
    case 'hmr': {
      const near = grid.within(p.x, p.y, AIM * 1.2);
      if (near.length === 0) return false;
      for (let i = 0; i < n && near.length > 0; i++) {
        const t = near.splice(Math.floor(world.rng() * near.length), 1)[0]!;
        const x = t.x;
        const y = t.y;
        grid.near(x, y, st.area, (e) => hit(world, e, st.dmg, p, w));
        flash(world, p, w, 'bolt', x, y, st.area, 0, st.dur);
      }
      return true;
    }
    case 'git_clean':
    case 'rm_rf': {
      // 뱀서 Pentagram: 화면 안의 적을 모두 지운다 (사신만 버틴다). 쓸 때마다 한 번 굴려서
      // - 대개는 경험치 없이 지우고, 화면의 경험치·회복 아이템·필드 아이템(피자·LGTM·백업·자석)도 함께 지운다
      // - '남길 확률'(단계와 운으로 오른다)에 걸리면 처치한 것처럼 경험치를 떨어뜨리고, 아이템은 그대로 둔다
      // 보물상자와 결전의 원인은 어느 쪽이든 지우지 않는다 (git clean 은 저절로 터지므로, 보스를 잡고 상자로 가는 사이에 터져도 상자는 남는다.
      // 지워진 보스의 상자도 그 자리에 떨어진다)
      // rm -rf node_modules 는 언제나 남기고, 화면의 경험치를 모두 나에게 끌어당긴다 (굴리기는 똑같이 한 번 한다: 보이는 난수의 흐름을 같게)
      // 화면 안 = 화면의 가장 먼 모서리 바로 바깥까지 (일반 적을 보내는 범위와 같다)
      const r = ENEMY_VIEW_RADIUS;
      const r2 = r * r;
      const inView = (x: number, y: number): boolean => (x - p.x) ** 2 + (y - p.y) ** 2 <= r2;
      const keep = world.rng() < st.chance || w === 'rm_rf';
      for (const e of world.enemies) {
        if (e.hp <= 0 || EN[e.type].killRes || !inView(e.x, e.y)) continue;
        if (keep) damage(world, e, e.hp, p, false, w);
        else erase(world, e, p, w);
      }
      if (!keep) {
        world.gems = world.gems.filter((g) => !inView(g.x, g.y));
        world.heals = world.heals.filter((h) => !inView(h.x, h.y));
        world.items = world.items.filter((it) => it.kind === 'chest' || it.kind === 'cause' || !inView(it.x, it.y));
      }
      if (w === 'rm_rf') {
        // 방금 떨어진 것까지 화면의 경험치를 모두 나에게 (이미 다른 사람에게 끌려가는 것은 그대로).
        // 끌려오는 동안 내가 레벨업을 골라도 놓지 않는다 (hold: sim.ts 의 경험치 처리)
        for (const g of world.gems) {
          if (g.to !== undefined || !inView(g.x, g.y)) continue;
          g.to = p.id;
          g.sp = GEM_PULL_SPEED;
          g.hold = true;
        }
      }
      flash(world, p, w, 'wipe', p.x, p.y, Math.min(255 * 4, r), w === 'rm_rf' ? 1 : 0, st.dur);
      return true;
    }
    case 'canary':
    case 'night_owl': {
      dropBombs(world, grid, p, w, petPosition(world, p, w), st);
      return true;
    }
    case 'broadcast':
    case 'multicast': {
      // 브로드캐스트는 위아래·좌우, 멀티캐스트는 대각선
      const dirs = 4;
      const turn = w === 'multicast' ? Math.PI / 4 : 0;
      for (let k = 0; k < dirs; k++) {
        const ang = turn + (k * Math.PI * 2) / dirs;
        for (let i = 0; i < n; i++) {
          const off = (i - (n - 1) / 2) * 7;
          fire(world, p, { kind: 'packet', w, x: p.x - Math.sin(ang) * off, y: p.y + Math.cos(ang) * off, ang, speed: st.speed, ttl: st.dur, dmg: st.dmg, pierce: st.pierce, r: st.area });
        }
      }
      return true;
    }
    case 'flooding': {
      // 패킷 플러딩 (0.4.0): 내 자리에서 물결이 퍼진다 (updateZones 의 sweepWave). 물결 n 겹을 따로 판정하면 같은 적을 0.1초 안에
      // n 번 때려 결과는 같고 일만 n 배라, 판정은 하나로 합치고 피해에 겹 수를 곱한다. 겹 수는 aux 로 보내 화면만 여러 겹으로 그린다.
      // 남는 시간 = 퍼지는 시간 + 한 틱 (생긴 틱부터 끝까지 퍼지는 틱까지 판정한다)
      const reach = st.speed * st.dur;
      addZone(world, { kind: 'wave', w, owner: p.id, x: p.x, y: p.y, r: reach, aux: Math.min(255, n), ttl: st.dur + DT, dmg: st.dmg * n, every: 0, band: st.area });
      return true;
    }
    case 'keyboard_cat':
    case 'wfh': {
      for (let i = 0; i < n; i++) {
        const shot = fire(world, p, { kind: 'cat', w, x: p.x, y: p.y, ang: world.rng() * Math.PI * 2, speed: st.speed, ttl: st.dur, dmg: st.dmg, pierce: 999, r: st.area, rehit: rehitOf(w) });
        if (shot) shot.turn = CAT_TURN;
      }
      return true;
    }
    case 'infinite_scroll':
    case 'doomscroll': {
      // 세로 띠가 지속 시간 동안 남아, 같은 적을 0.5초에 한 번 다치게 한다 (뱀서 Song of Mana 는 1초. 0.4.0: 지속 1초인 띠가
      // 두 번째로 맞히는 틱에 사라져, 지속이 느는 3·7단계에서 오히려 약해졌다)
      // 둠스크롤링은 더 길다
      const height = w === 'doomscroll' ? DOOMSCROLL_HEIGHT : SCROLL_HEIGHT;
      addZone(world, { kind: 'band', w, owner: p.id, x: p.x, y: p.y, r: st.area, aux: Math.min(255, Math.round(height / 4)), ttl: st.dur, dmg: st.dmg, every: rehitOf(w) });
      return true;
    }
    case 'commit_history': {
      trimTrail(world, p, TRAIL_MAX - n);
      // 개수만큼 조금씩 비켜서 남긴다
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * 8;
        addZone(world, { kind: 'trail', w, owner: p.id, x: p.x - p.fy * off, y: p.y + 4 + p.fx * off, r: st.area, aux: 0, ttl: st.dur, dmg: st.dmg, every: rehitOf(w) });
      }
      p.trailX = p.x;
      p.trailY = p.y;
      return true;
    }
    case 'grass': {
      // 잔디 심기 (1.1.0): 바둑판 칸에 맞춰, 걷는 쪽에 수직으로 개수만큼 나란히 심는다 (GitHub 의 잔디밭처럼 줄이 맞는다).
      // 이미 내 잔디가 있는 칸에는 심지 않는다: 같은 자리를 맴돌아도 겹쳐서 세지지 않고, 먼저 심은 것이 계속 자란다
      const cell = st.area * GRASS_CELL;
      const cells: [number, number][] = [];
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * cell;
        const x = (Math.floor((p.x - p.fy * off) / cell) + 0.5) * cell;
        const y = (Math.floor((p.y + 4 + p.fx * off) / cell) + 0.5) * cell;
        const taken = (ox: number, oy: number): boolean => Math.abs(ox - x) < cell / 2 && Math.abs(oy - y) < cell / 2;
        if (cells.some(([cx, cy]) => taken(cx, cy)) || world.zones.some((z) => z.owner === p.id && z.w === w && z.ttl > 0 && taken(z.x, z.y))) continue;
        cells.push([x, y]);
      }
      let bodies = 0;
      for (const q of world.players.values()) if (q.alive) bodies++;
      trimTrail(world, p, Math.min(GRASS_MAX, Math.floor(GRASS_ROOM / bodies)) - cells.length);
      for (const [x, y] of cells) addZone(world, { kind: 'trail', w, owner: p.id, x, y, r: st.area, aux: 0, ttl: st.dur, dmg: st.dmg, every: rehitOf(w) });
      return true;
    }
    case 'code_freeze':
    case 'absolute_zero': {
      // 시곗바늘처럼 쏠 때마다 30도씩 돈다 (뱀서 Clock Lancet). 빙결 저항이 1 보다 큰 적(스파게티 코드, God Class, 월요일 아침)은 얼지 않는다.
      // 스파게티 코드·God Class 는 방화벽에 맞아 저항이 1 까지 내려가면 언다. 월요일 아침은 방화벽의 약화를 받지 않아 끝까지 얼지 않는다
      // 절대 영도는 광선 셋이 120도씩 벌어져 함께 돈다 (0.6.0)
      p.freezeDir = (p.freezeDir + 1) % 12;
      const beams = w === 'absolute_zero' ? 3 : 1;
      for (let b = 0; b < beams; b++) {
        const a = -Math.PI / 2 + ((p.freezeDir + b * 4) * Math.PI) / 6;
        const ax = Math.cos(a);
        const ay = Math.sin(a);
        // 0.4.0: 폭 10 → 16, 맞은 버그는 조금 다친다 (얼지 않는 적도 다친다)
        strip(grid, p.x, p.y, ax, ay, st.area, FREEZE_BEAM_WIDTH, (e) => {
          // 광선이 나가는 쪽(앞)에 있는 적만: 바로 옆에 붙은 적이 방향과 상관없이 늘 얼지 않게
          if ((e.x - p.x) * ax + (e.y - p.y) * ay < 0) return;
          hit(world, e, st.dmg, p, w);
          if (e.hp > 0 && e.resFreeze <= 1) e.frozen = Math.max(e.frozen, st.dur);
        });
        flash(world, p, w, 'beam', p.x, p.y, st.area, angleByte(a), 0.25);
      }
      return true;
    }
    case 'two_factor':
    case 'security_key': {
      // 방패를 다시 채운다 (맞을 때 하나씩 쓰인다: sim.ts)
      p.charges = n;
      return true;
    }
    case 'sprint': {
      // 옆으로 여러 번 벤다: 짝수 번째는 바라보는 쪽, 홀수 번째는 반대쪽 (0.4.0. 예전에는 바라보는 쪽만).
      // 쉬지 않고 걸은 거리만큼 고정 피해가 더해진다 (Stack Overflow 는 붙지 않는다).
      // 뱀서는 걸은 거리 ÷ 200,000 (단위 없음). 우리는 기본 속도로 1초 걸을 때 +1, 상한은 단계 × SPRINT_BONUS_PER_LEVEL
      const bonus = Math.min(SPRINT_BONUS_PER_LEVEL * lv(p, w), (p.moveTime * moveSpeedOf(p)) / PLAYER_BASE_SPEED);
      for (let i = 0; i < n; i++) {
        const side = i % 2 === 0 ? p.face : -p.face;
        const y = p.y + (i % 2 === 0 ? -1 : 1) * Math.ceil(i / 2) * 8;
        strip(grid, p.x, y, side, 0, st.area, 10, (e) => hit(world, e, st.dmg + bonus, p, w));
        flash(world, p, w, 'slash', p.x + (side * st.area) / 2, y, st.area, angleByte(side > 0 ? 0 : Math.PI), st.dur);
      }
      return true;
    }
    case 'hackathon': {
      // 해커톤 (1.1.0): 스프린트처럼 걸은 만큼 고정 피해가 더해지되 더 빨리, 더 많이 오른다. 한 줄이 더 넓고,
      // 양옆 모두 가운데부터 위아래로 번갈아 늘어선다 (스프린트는 한쪽이 위로만, 한쪽이 아래로만 늘어선다)
      const bonus = Math.min(HACKATHON_BONUS_MAX, (HACKATHON_BONUS_RATE * p.moveTime * moveSpeedOf(p)) / PLAYER_BASE_SPEED);
      for (let i = 0; i < n; i++) {
        const side = i % 2 === 0 ? p.face : -p.face;
        const row = i >> 1;
        const y = p.y + (row % 2 === 0 ? 1 : -1) * Math.ceil(row / 2) * HACKATHON_GAP;
        strip(grid, p.x, y, side, 0, st.area, HACKATHON_WIDTH, (e) => hit(world, e, st.dmg + bonus, p, w));
        // 각도의 맨 아래 비트를 켜서 복붙 코딩의 베기와 다르게 그리게 한다 (render.ts)
        flash(world, p, w, 'slash', p.x + (side * st.area) / 2, y, st.area, angleByte(side > 0 ? 0 : Math.PI) | 1, st.dur);
      }
      return true;
    }
    case 'logic_bomb':
    case 'fork_bomb': {
      // 멀티스레드 (뱀서 Bracelet): 무작위 적 하나에게 여러 발을 한꺼번에. 지속 시간만큼만 날아간다.
      // 포크 폭탄 (0.6.0) 은 스레드마다 무작위 적을 따로 고른다
      const t = randomTarget(world, grid, p, aimOf(p));
      if (!t) return false;
      const base = Math.atan2(t.y - p.y, t.x - p.x);
      for (let i = 0; i < n; i++) {
        let ang: number;
        if (w === 'fork_bomb') {
          const u = i === 0 ? t : randomTarget(world, grid, p, aimOf(p))!;
          ang = Math.atan2(u.y - p.y, u.x - p.x);
        } else {
          // 부채꼴 0.06rad (0.4.0: 0.15 는 77px 너머에서 옆 스레드가 빗나갔다)
          ang = base + (i - (n - 1) / 2) * 0.06;
        }
        fire(world, p, { kind: 'bomb', w, x: p.x, y: p.y, ang, speed: st.speed, ttl: st.dur, dmg: st.dmg, pierce: st.pierce, r: Math.max(3, st.area / 4) });
      }
      return true;
    }
    case 'firewall':
    case 'do_not_disturb':
    case 'rubber_duck':
    case 'code_review':
    case 'monitoring':
      return true;
  }
}
