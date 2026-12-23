/**
 * 위험 구역(1.2.0): 예고하고 때리는 공격. 가장 중요한 약속은 '걸어서 피할 수 있다' 이다.
 * 여기서는 실제 시뮬레이션 안에서, 알아챈 구역만 보고 길을 다시 짜며 걷는 사람(dodger)을 보스 곁에 세워 확인한다.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { damage } from './combat';
import {
  ADR_TIMES,
  ALERT,
  ATTACK_WINDOW,
  BOSS_STAGGER,
  CHARACTER_IDS,
  DT,
  ENEMIES,
  MAX_HAZARDS,
  PLAYER_BASE_SPEED,
  POOL_EVERY,
  THREATS,
  addHazard,
  addPlayer,
  buildSnapshot,
  createWorld,
  hazardAngle,
  hazardHits,
  hazardScale,
  moveSpeedOf,
  setInput,
  spawnEnemy,
  step,
  warnFor,
  type CharacterId,
  type Enemy,
  type EnemyId,
  type Hazard,
  type Player,
  type World,
} from './index';

/** 웨이브도 따로 나오는 적도 없이, 맞아도 쓰러지지 않는 한 사람. minute 분부터 */
function quiet(seed: number, minute = 1, char: CharacterId = 'junior'): { w: World; p: Player } {
  const w = createWorld(seed);
  const p = addPlayer(w, 'a', false, 'console_log', char);
  p.up = {};
  p.xpNext = 1e12;
  p.hp = 1e9;
  p.adrNo = ADR_TIMES.length; // 결정도 티켓도 끼어들지 않게
  w.tickets.next = 1e9;
  w.itemCd = w.magnetCd = 1e9;
  w.tick = Math.round((minute * 60) / DT);
  w.time = w.tick * DT;
  return { w, p };
}
/** 놓아 둔 적만 남긴 채 한 틱 (alerts: 장애 알림도 함께) */
function tick(w: World, keep: readonly Enemy[], alerts = false): void {
  w.wave = Math.floor((w.time + DT) / 60);
  w.spawnCd = 1e9;
  w.pending = [];
  if (!alerts) w.threat.alert = 1e9;
  step(w, DT);
  w.enemies = w.enemies.filter((e) => keep.includes(e));
}
/** (dx, dy) 옆에, 다음 틱부터 공격할 수 있는 적 */
function foe(w: World, p: Player, type: EnemyId, dx: number, dy: number, phase = 0): Enemy {
  const e = spawnEnemy(w, type, p, p.x + dx, p.y + dy);
  e.brain!.next = 0;
  if (type === 'outage') {
    e.phase = phase;
    w.finale.at = w.time;
    w.finale.cause = 1e9;
  }
  return e;
}

/* ───────────── 걸어서 피하는 사람 ───────────── */

type Dir = [number, number];
const DIRS: Dir[] = Array.from({ length: 16 }, (_, i) => [Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8)]);
interface Spot {
  x: number;
  y: number;
  /** 여기까지 dir 로 n 틱 걸어왔다 */
  dir: Dir;
  n: number;
  from: Spot | null;
  far: number;
}
/** 이 틱에 이 구역이 누군가를 때릴 수 있는지 (아무것도 때리지 않는 틱은 한 번에 건너뛴다) */
const strikes = (h: Hazard, t: number): boolean => {
  const k = t - h.born - h.warn;
  return k >= 0 && k < h.live && (h.kind === 'blast' ? k === 0 : h.kind === 'pool' ? k % POOL_EVERY === 0 : true);
};
/** 아는 구역에 하나도 안 맞고 끝까지 걷는 길 (한 틱에 v px). 없으면 null. 갈 수 있는 자리를 3px 칸마다 하나씩 남기며 앞으로 굴린다 */
function escape(known: readonly Hazard[], t: number, x: number, y: number, v: number): Dir[] | null {
  const end = Math.max(t, ...known.map((h) => h.born + h.warn + h.live - 1));
  let front: Spot[] = [{ x, y, dir: [0, 0], n: 0, from: null, far: 0 }];
  while (t < end) {
    let gap = 1;
    while (gap < 8 && t + gap < end && !known.some((h) => strikes(h, t + gap))) gap++;
    t += gap;
    const now = known.filter((h) => strikes(h, t));
    const cells = new Map<number, Spot>();
    const put = (s: Spot, dir: Dir): void => {
      const nx = s.x + dir[0] * v * gap;
      const ny = s.y + dir[1] * v * gap;
      const key = Math.round(nx / 3) * 100_003 + Math.round(ny / 3);
      const far = (nx - x) ** 2 + (ny - y) ** 2;
      const was = cells.get(key);
      if ((was && was.far >= far) || now.some((h) => hazardHits(h, t, nx, ny))) return;
      cells.set(key, { x: nx, y: ny, dir, n: gap, from: s, far });
    };
    for (const s of front) {
      for (const part of gap > 2 ? [1, 0.6, 0.3] : [1]) for (const d of DIRS) put(s, [d[0] * part, d[1] * part]);
      put(s, [0, 0]);
    }
    const next = [...cells.values()];
    if (next.length === 0) return null;
    // 너무 많으면 고르게 솎는다
    const each = Math.max(1, next.length / 90);
    front = next.filter((_, i) => Math.floor(i / each) !== Math.floor((i - 1) / each));
  }
  const path: Dir[] = [];
  for (let s: Spot | null = front.reduce((a, b) => (b.far < a.far ? b : a)); s?.from; s = s.from) for (let i = 0; i < s.n; i++) path.push(s.dir);
  return path.reverse();
}

type Walk = 'dodge' | 'still' | 'line' | 'circle';
/**
 * 적들 곁에서 seconds 초를 보내며 맞은 구역을 센다. dodge 는 예고가 뜨고 0.25초가 지나야 알아채고, 그때까지는 가던 대로 걷는다.
 * 그때그때 아는 것만으로 길을 짠다: 다음에 무엇이 올지는 모른다
 */
function survive(o: { types: [EnemyId, number?][]; minute: number; seed: number; walk: Walk; char?: CharacterId; seconds?: number; alerts?: boolean }): { hits: string[]; thrown: number } {
  const { w, p } = quiet(o.seed, o.minute, o.char);
  const rnd = (n: number): number => (Math.sin(o.seed * 91.7 + n * 47.3) + 1) / 2;
  const foes = o.types.map(([type, phase], i) => {
    const a = rnd(i) * 7;
    return foe(w, p, type, Math.cos(a) * (55 + rnd(i + 9) * 30), Math.sin(a) * (55 + rnd(i + 9) * 30), phase);
  });
  w.threat.alert = 0.5;
  const v = moveSpeedOf(p) * DT;
  const live = new Set<Hazard>();
  const known = new Set<Hazard>();
  const hits: string[] = [];
  let thrown = 0;
  let path: Dir[] = [];
  let turn = rnd(5) * 7;
  for (let i = 0; i < (o.seconds ?? 9) / DT; i++) {
    let fresh = false;
    for (const h of w.hazards) {
      if (!live.has(h)) {
        live.add(h);
        thrown++;
      }
      if (!known.has(h) && w.tick - h.born >= 5) {
        known.add(h);
        fresh = true;
      }
    }
    for (const h of known) if (!w.hazards.includes(h)) known.delete(h);
    if (o.walk === 'circle') turn += 0.6 * DT;
    if (o.walk === 'dodge' && i % 30 === 0) turn = rnd(i) * 7;
    let dir: Dir = o.walk === 'still' ? [0, 0] : [Math.cos(turn), Math.sin(turn)];
    if (o.walk === 'dodge' && known.size > 0) {
      if (fresh) path = escape([...known], w.tick, p.x, p.y, v) ?? [];
      dir = path.shift() ?? [0, 0];
    }
    setInput(w, p.id, dir[0], dir[1]);
    p.iframe = 0;
    tick(w, foes, o.alerts);
    for (const h of live) {
      if (h.kind === 'pool' ? hazardHits(h, w.tick, p.x, p.y) : h.hit?.has(p.id)) hits.push(`${h.from ?? '장애 알림'}의 ${h.kind}`);
      if (h.kind !== 'pool' ? h.hit?.has(p.id) : w.tick >= h.born + h.warn + h.live) live.delete(h);
    }
  }
  return { hits, thrown };
}

/** 모든 공격과 그것이 나오는 분 (전면 장애는 단계마다) */
const ATTACKS: [EnemyId, number, number?][] = [
  ['boss_bug', 1], ['boss_bug', 21], ['god_class', 6], ['monolith', 9], ['legacy_code', 15], ['spaghetti', 19], ['mainframe', 9], ['y2k', 6], ['y2k', 19],
  ['stack_trace', 5], ['oom', 5], ['goto', 5], ['outage', 28, 0], ['outage', 28, 1], ['outage', 28, 2],
];

for (const [type, minute, phase] of ATTACKS) {
  test(`걸어서 피할 수 있다: ${ENEMIES[type].name} (${minute}분${phase === undefined ? '' : `, ${phase + 1}단계`}). 가만히 서 있으면 맞는다`, () => {
    for (const char of CHARACTER_IDS) {
      for (const seed of [1, 2]) {
        const { hits, thrown } = survive({ types: [[type, phase]], minute, seed, char, walk: 'dodge' });
        assert.ok(thrown > 0, `${char}: 공격했다`);
        assert.deepEqual(hits, [], `${char} 시드 ${seed}`);
      }
    }
    assert.ok(survive({ types: [[type, phase]], minute, seed: 1, walk: 'still' }).hits.length > 0, '서 있으면 맞는다');
  });
}

test('두 예고가 겹쳐도 피할 틈이 남는다: 보스 둘, 장애 알림과 보스, 전면 장애와 남아 있던 보스', () => {
  const both: [[EnemyId, number?][], number, boolean][] = [
    [[], 26, true],
    [[['legacy_code'], ['boss_bug']], 17, true],
    [[['monolith'], ['boss_bug']], 21, true],
    [[['god_class'], ['y2k']], 25, true],
    [[['mainframe'], ['boss_bug']], 26, true],
    [[['outage', 0], ['mainframe']], 28, false],
    [[['outage', 1], ['boss_bug']], 28, false],
    [[['outage', 2], ['mainframe']], 28, false],
  ];
  for (const [types, minute, alerts] of both) {
    const { hits, thrown } = survive({ types, minute, alerts, seed: 3, char: 'senior', walk: 'dodge' });
    assert.ok(thrown > 2);
    assert.deepEqual(hits, [], `${types.map((t) => t.join(' ')).join(' + ') || '알림만'} ${minute}분`);
  }
});

test('한쪽으로만 가는 것은 통하지 않는다: 곧게 가거나 같은 쪽으로 돌기만 하면 어느 후반 보스에게나 맞는다', () => {
  for (const [type, minute, phase] of ATTACKS) {
    if (!ENEMIES[type].boss || minute < 6) continue;
    const lazy = (['line', 'circle'] as const).map((walk) => [1, 2, 3, 4, 5, 6].reduce((n, seed) => n + survive({ types: [[type, phase]], minute, seed, walk, seconds: 20 }).hits.length, 0));
    assert.ok(Math.max(...lazy) >= 2, `${type} ${phase ?? ''}: 곧게 ${lazy[0]}대, 돌면 ${lazy[1]}대`);
  }
});

test('화면 안에 있을 때만 시작한다: 시전자의 자리에서 나가는 공격은 좌우 90px, 위아래 150px 안에서만', () => {
  for (const type of ['boss_bug', 'monolith', 'y2k', 'stack_trace', 'goto'] as const) {
    for (const [dx, dy, starts] of [[ATTACK_WINDOW.dx + 12, 0, false], [-80, 0, true], [0, 80, true]] as const) {
      const { w, p } = quiet(3, 9);
      const e = foe(w, p, type, dx, dy);
      tick(w, [e]);
      assert.equal(w.hazards.length > 0, starts, `${type} (${dx}, ${dy})`);
    }
  }
  // 사람 자리에 놓는 것은 멀리서도 시작한다. God Class 와 전면 장애는 화면 밖에 있으면 제 자리에서 나오는 것(탄 고리, 광선, 고리) 대신 원을 놓는다:
  // 전면 장애는 어느 단계에서도, 옆으로 비켜 걷는 것만으로 공격을 멈추게 할 수 없다
  for (const [type, phase] of [['god_class', 0], ['legacy_code', 0], ['spaghetti', 0], ['mainframe', 0], ['outage', 0], ['outage', 1], ['outage', 2]] as const)
    for (const n of [0, 1]) {
      const { w, p } = quiet(3, 28);
      const e = foe(w, p, type, 200, 0, phase);
      e.brain!.n = n;
      tick(w, [e]);
      assert.ok(w.hazards.length > 0, `${type} ${phase}`);
      assert.ok(w.hazards.every((h) => ['blast', 'lane', 'pool'].includes(h.kind) && (h.kind !== 'blast' || Math.hypot(h.x - p.x, h.y - p.y) < 1)), `${type} ${phase}: 사람 자리에`);
    }
});

test('시전자가 쓰러지면 아직 안 터진 구역이 사라지고 화면에도 알린다. 날아간 탄만 남는다', () => {
  const { w, p } = quiet(4, 6);
  const e = foe(w, p, 'god_class', 60, 0);
  tick(w, [e]);
  assert.equal(w.hazards.length, 3);
  const ids = w.hazards.map((h) => h.id);
  damage(w, e, 1e9, p);
  tick(w, []);
  assert.equal(w.hazards.length, 0);
  assert.deepEqual(buildSnapshot(w, p.id)!.zr, ids);

  for (const [wait, left] of [[2, 0], [20, 8]] as const) {
    const { w, p } = quiet(4, 6);
    const e = foe(w, p, 'god_class', 80, 0);
    e.brain!.n = 1;
    for (let i = 0; i < wait; i++) tick(w, [e]);
    damage(w, e, 1e9, p);
    tick(w, []);
    assert.equal(w.hazards.filter((h) => h.kind === 'ball').length, left, `${wait}틱: 탄 ${left}발`);
  }
});

test('얼면 준비하던 공격을 거두고, 녹은 뒤 처음부터 한다. 달리던 중이면 몸도 띠도 멈춘다', () => {
  const { w, p } = quiet(5, 21);
  const e = foe(w, p, 'boss_bug', 60, 0);
  tick(w, [e]);
  assert.equal(w.hazards.length, 1);
  e.frozen = 0.5;
  tick(w, [e]);
  assert.equal(w.hazards.length, 0, '준비를 거뒀다');
  while (e.frozen > 0) tick(w, [e]);
  while (w.hazards.length === 0) tick(w, [e]);
  const h = w.hazards[0]!;
  assert.equal(h.born, w.tick, '녹은 뒤 새로 예고한다');
  while (w.tick < h.born + h.warn + 3) tick(w, [e]);
  const x = e.x;
  e.frozen = 0.5;
  tick(w, [e]);
  assert.deepEqual([w.hazards.length, e.x], [0, x]);

  // 이미 때리고 있는 것(웅덩이)은 얼어도 남는다
  const old = foe(w, p, 'legacy_code', 100, 0);
  w.threat.bossAt = -100;
  tick(w, [old]);
  while (w.tick < w.hazards[0]!.born + w.hazards[0]!.warn + 2) tick(w, [old]);
  old.frozen = 1;
  tick(w, [old]);
  assert.equal(w.hazards.length, 5);
});

test('돌진: 몸이 띠와 똑같이 간다. 준비하는 동안 떠밀려도 예고한 자리에서 나가고, 그동안은 닿아도 아프지 않다', () => {
  const { w, p } = quiet(6, 1);
  p.hp = 100;
  const e = foe(w, p, 'boss_bug', 100, 0);
  e.x = p.x + 80;
  tick(w, [e]);
  const h = w.hazards[0]!;
  const v = h.len / h.live;
  for (let k = -h.warn + 1; k < h.live; k++) {
    if (k < 0) e.y += 5; // 버그 떼에 떠밀린다
    p.x = e.x; // 몸이 겹쳐 있어도
    p.y = e.y + 40;
    tick(w, [e]);
    const go = v * Math.max(0, k + 1);
    assert.ok(Math.hypot(e.x - (h.x + Math.cos(hazardAngle(h.a)) * go), e.y - (h.y + Math.sin(hazardAngle(h.a)) * go)) < 1e-6, `${k}틱`);
  }
  // 서서 하는 공격(광선)도 떠밀리지 않는다. 다만 되살아난 사람이 크게 밀쳐 내면 그 자리에서 이어 간다
  const { w: w2, p: p2 } = quiet(6, 6);
  const y2k = foe(w2, p2, 'y2k', 60, 0);
  tick(w2, [y2k]);
  const at = { ...w2.hazards[0]! };
  for (let i = 0; i < 40; i++) {
    y2k.x += 5;
    tick(w2, [y2k]);
  }
  assert.deepEqual([y2k.x, y2k.y], [at.x, at.y], '광선의 축에 서 있다');
  y2k.x += 90;
  tick(w2, [y2k]);
  tick(w2, [y2k]);
  assert.equal(y2k.x, at.x + 90);

  const still = quiet(6, 1);
  still.p.hp = 100;
  const near = foe(still.w, still.p, 'boss_bug', 4, 0);
  for (let i = 0; i < 10; i++) tick(still.w, [near]);
  assert.equal(still.p.hp, 100, '준비하는 동안에는 닿아도 다치지 않는다');
});

test('구역 하나는 한 사람을 한 번만 때린다. 웅덩이만 0.5초마다. 탄은 맞으면 사라지고, 무적으로 넘긴 공격이 뒤늦게 때리지 않는다', () => {
  const hurt = (kind: Hazard['kind'], live: number, len = 0): { n: number; w: World } => {
    const { w, p } = quiet(7);
    addHazard(w, { kind, x: p.x, y: p.y, r: 20, len, ex: kind === 'sweep' ? 1 : 0, warn: 2, live, power: 10 });
    let n = 0;
    for (let i = 0; i < 40; i++) {
      const hp = p.hp;
      p.iframe = 0;
      tick(w, []);
      if (p.hp < hp) n++;
    }
    return { n, w };
  };
  assert.deepEqual([hurt('blast', 5).n, hurt('lane', 20, 60).n, hurt('sweep', 30, 60).n, hurt('pool', 30).n], [1, 1, 1, 3]);
  const ball = hurt('ball', 30, 20);
  assert.equal(ball.n, 1);
  assert.equal(ball.w.gone.length, 1, '맞은 탄이 사라진 것을 화면에도 알린다');

  const { w, p } = quiet(7);
  addHazard(w, { kind: 'sweep', x: p.x, y: p.y, r: 20, len: 60, ex: 1, warn: 1, live: 30, power: 10 });
  p.iframe = 0.3;
  const hp = p.hp;
  for (let i = 0; i < 25; i++) tick(w, []);
  assert.equal(p.hp, hp, '무적일 때 지나간 공격');
});

test('동시에 80개까지. 한 벌인 공격은 다 놓을 자리가 없으면 시작하지 않고, OOM 은 서서 굳지 않는다', () => {
  for (const [type, free] of [['mainframe', 9], ['god_class', 2], ['spaghetti', 5], ['legacy_code', 4], ['monolith', 1], ['oom', 0], ['boss_bug', 0]] as const) {
    const { w, p } = quiet(8, 9);
    for (let i = 0; i < MAX_HAZARDS - free; i++) addHazard(w, { kind: 'pool', x: p.x + 5000, y: 0, r: 5, warn: 10, live: 500, power: 1 });
    const e = foe(w, p, type, 40, 0);
    const x = e.x;
    tick(w, [e]);
    assert.equal(w.hazards.length, MAX_HAZARDS - free, `${type}: 반쪽만 놓지 않는다`);
    assert.notEqual(e.x, x, `${type}: 계속 걷는다`);
  }
  const { w, p } = quiet(8, 28);
  const crowd = (['outage', 'mainframe', 'spaghetti', 'god_class', 'legacy_code', 'mainframe', 'spaghetti'] as const).map((t, i) => foe(w, p, t, 40 + i * 10, 0, 1));
  for (let i = 0; i < 600; i++) {
    tick(w, crowd);
    assert.ok(w.hazards.length <= MAX_HAZARDS);
  }
});

test('피해: 8분을 넘긴 1분마다 10%씩 세진다. 장애 알림은 2 + 0.9 × 분이고 더 곱하지 않는다', () => {
  for (const [minute, scale] of [[1, 1], [8, 1], [18, 2], [28, 3]] as const) {
    const { w, p } = quiet(9, minute);
    assert.ok(Math.abs(hazardScale(w) - scale) < 1e-9);
    const e = foe(w, p, 'boss_bug', 60, 0);
    tick(w, [e]);
    assert.ok(Math.abs(w.hazards[0]!.power - 18 * scale) <= 0.5, `${minute}분: ${w.hazards[0]!.power}`);
  }
  const { w } = quiet(9, 22);
  w.threat.alert = 0;
  tick(w, [], true);
  assert.equal(w.hazards.length, 3);
  for (const h of w.hazards) assert.deepEqual([h.r, h.warn, h.by, h.from, Math.round(h.power * 100) / 100], [44, 24, -1, null, 21.8]);
});

test('장애 알림: 12~28분에만, 갈수록 자주. 가는 쪽 앞에 하나, 옆에 나머지. 결전 중과 고르는 사람에게는 오지 않는다', () => {
  const bursts = (minute: number, seconds: number): { times: number; each: number } => {
    const { w } = quiet(10, minute);
    let times = 0;
    let most = 0;
    const seen = new Set<number>();
    w.threat.alert = ALERT.every;
    for (let i = 0; i < seconds / DT; i++) {
      tick(w, [], true);
      const fresh = w.hazards.filter((h) => h.by === -1 && !seen.has(h.id));
      for (const h of fresh) seen.add(h.id);
      if (fresh.length > 0) times++;
      most = Math.max(most, fresh.length);
    }
    return { times, each: most };
  };
  assert.deepEqual(bursts(11, 59), { times: 0, each: 0 });
  assert.deepEqual(bursts(12, 21), { times: 4, each: 1 });
  assert.equal(bursts(15, 20).each, 1);
  assert.equal(bursts(17, 20).each, 2);
  assert.equal(bursts(21, 20).each, 3);
  assert.equal(bursts(26, 20).times, 6, '26분: 첫 알림 뒤로 2.6초마다');
  assert.equal(bursts(28, 20).times, 0, '28분부터는 전면 장애가 맡는다');

  const { w, p } = quiet(10, 22);
  setInput(w, p.id, 1, 0);
  w.threat.alert = 0;
  tick(w, [], true);
  const [lead, ...side] = w.hazards;
  assert.ok(Math.abs(lead!.x - p.x - PLAYER_BASE_SPEED * 0.6) < 0.01 && lead!.y === p.y);
  for (const h of side) assert.ok(Math.hypot(h.x - p.x, h.y - p.y) >= 50 && Math.hypot(h.x - p.x, h.y - p.y) <= 90);
});

test('장애 알림은 함께 하면 사람마다 따로 온다: 한 틱에 6개까지, 첫 원은 누구에게나, 남는 몫은 돌아가며', () => {
  const { w, p } = quiet(11, 22);
  const team = [p, ...[1, 2, 3].map((i) => addPlayer(w, `p${i}`))];
  team.forEach((q, i) => {
    q.x = i * 1000;
    q.y = 0;
    q.hp = 1e9;
    q.xpNext = 1e12;
    q.up = {};
    q.adrNo = ADR_TIMES.length;
  });
  const got = team.map(() => 0);
  for (let k = 0; k < 4; k++) {
    w.threat.alert = 0;
    w.hazards = [];
    tick(w, [], true);
    assert.equal(w.hazards.length, ALERT.perTick);
    team.forEach((q, i) => {
      const n = w.hazards.filter((h) => Math.abs(h.x - q.x) < 200).length;
      assert.ok(n >= 1, `${i}번: 첫 원`);
      got[i]! += n;
    });
  }
  assert.deepEqual(got, [6, 6, 6, 6], '늘 같은 사람만 더 받지 않는다');
  team[1]!.offers = ['coffee'];
  w.hazards = [];
  w.threat.alert = 0;
  tick(w, [], true);
  assert.ok(!w.hazards.some((h) => Math.abs(h.x - 1000) < 200), '고르는 사람에게는 놓지 않는다');
});

test('보스가 둘이면 0.8초 안에 함께 시작하지 않는다', () => {
  const { w, p } = quiet(12, 20);
  const a = foe(w, p, 'mainframe', 80, 0);
  const b = foe(w, p, 'spaghetti', -80, 0);
  const born = new Map<number, number>();
  for (let i = 0; i < 400; i++) {
    tick(w, [a, b]);
    for (const h of w.hazards) if (h.born === w.tick) born.set(w.tick, h.by);
  }
  const starts = [...born];
  assert.ok(starts.length >= 6 && new Set(born.values()).size === 2);
  for (const [i, [t, by]] of starts.entries()) if (i > 0 && by !== starts[i - 1]![1]) assert.ok(t - starts[i - 1]![0] >= BOSS_STAGGER, `${t - starts[i - 1]![0]}틱`);
});

test('goto 의 돌진은 한 사람 둘레에 둘까지, 한 마리는 6~9초에 한 번', () => {
  const { w, p } = quiet(13, 5);
  const pack = Array.from({ length: 30 }, (_, i) => foe(w, p, 'goto', Math.cos(i) * 80, Math.sin(i) * 80));
  const last = new Map<number, number>();
  for (let i = 0; i < 400; i++) {
    tick(w, pack);
    assert.ok(w.hazards.length <= 2);
    for (const h of w.hazards) {
      if (h.born !== w.tick) continue;
      const was = last.get(h.by);
      if (was !== undefined) assert.ok(h.born - was >= 120);
      last.set(h.by, h.born);
    }
  }
  assert.ok(last.size > 4);
});

test('스택 트레이스와 OOM: 3분과 4분부터 따로 나오고, 수에 상한이 있다. 결전이 시작되면 더 나오지 않는다', () => {
  const count = (minute: number, seconds: number, stage: World['stage'] = 'office'): [number, number] => {
    const { w } = quiet(14, minute);
    w.stage = stage;
    for (let i = 0; i < seconds / DT; i++) {
      tick(w, w.enemies);
      w.enemies = w.enemies.filter((e) => e.type === 'stack_trace' || e.type === 'oom');
      for (const e of w.enemies) e.frozen = 1; // 터지거나 쏘지 않고 세기만
    }
    return [w.enemies.filter((e) => e.type === 'stack_trace').length, w.enemies.filter((e) => e.type === 'oom').length];
  };
  assert.deepEqual(count(2, 55), [0, 0]);
  assert.deepEqual(count(3, 4 * 5 + 1), [3, 0], '3분: 1 + 분/3 마리까지');
  assert.equal(count(4, 30)[1], 3);
  assert.deepEqual(count(20, 60), [THREATS.stack_trace.most, THREATS.oom.most]);
  assert.deepEqual(count(20, 60, 'basement'), [THREATS.stack_trace.most, THREATS.oom.most], '두 스테이지 모두');
  assert.deepEqual(count(28, 40), [0, 0]);
});

test('OOM: 다가와 부풀다가 터져 사람과 옆의 버그를 함께 다치게 한다 (처치 수에는 넣지 않는다). 먼저 잡으면 터지지 않는다', () => {
  for (const killed of [false, true]) {
    const { w, p } = quiet(15, 4);
    p.hp = 100;
    const boom = foe(w, p, 'oom', 30, 0);
    const bug = spawnEnemy(w, 'merge_conflict', p, p.x + 60, p.y);
    const boss = spawnEnemy(w, 'monolith', p, p.x + 60, p.y + 10);
    boss.brain!.next = 1e9;
    for (const e of [bug, boss]) e.spd = 0;
    tick(w, [boom, bug, boss]);
    assert.deepEqual([w.hazards.length, w.hazards[0]!.warn], [1, warnFor(44)]);
    if (killed) damage(w, boom, 1e9, p);
    const [kills, bossHp] = [p.kills, boss.hp];
    for (let i = 0; i < warnFor(44) + 2; i++) tick(w, [boom, bug, boss]);
    assert.equal(p.hp, killed ? 100 : 82, '반경 44 안에 서 있었다');
    assert.equal(w.enemies.includes(bug), killed, '체력 70 < 60 + 25 × 4분');
    assert.ok(!w.enemies.includes(boom));
    assert.equal(p.kills, kills);
    assert.equal(boss.hp, bossHp, '보스는 다치지 않는다');
  }
});
