/** 최종 보스 '전면 장애'(1.2.0): 28분의 등장, 단계와 상한, 원인, 쓰러진 뒤, 30:00 에 이긴 채로 끝나기. 못 이긴 판의 30:00 은 vs-rules.test.ts */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { damage } from './combat';
import {
  ADR_TIMES,
  CAUSE_REACH,
  DT,
  ENEMIES,
  FINALE,
  FINALE_TIME,
  STAGES,
  STAGE_IDS,
  STAGE_TIME,
  WIN_SCENE_SECONDS,
  SnapshotDecoder,
  SnapshotEncoder,
  addHazard,
  addPlayer,
  buildSnapshot,
  closeChest,
  createWorld,
  curseOf,
  pickOffer,
  setInput,
  spawnEnemy,
  step,
  type Enemy,
  type Player,
  type World,
} from './index';

/** 28:00 직전의 판. 무기는 없고 맞아도 쓰러지지 않는다 */
function eve(seed: number, people = 1): { w: World; ps: Player[]; p: Player } {
  const w = createWorld(seed);
  const ps = Array.from({ length: people }, (_, i) => addPlayer(w, `p${i}`));
  for (const p of ps) {
    p.up = {};
    p.level = 50;
    p.xpNext = 1e12;
    p.hp = 1e9;
    p.adrNo = ADR_TIMES.length; // 결정도 티켓도 끼어들지 않게
  }
  w.tickets.next = 1e9;
  w.itemCd = w.magnetCd = 1e9;
  w.tick = Math.round(FINALE_TIME / DT) - 2;
  w.time = w.tick * DT;
  w.wave = 27;
  w.spawnCd = 1e9; // 28분의 웨이브부터
  return { w, ps, p: ps[0]! };
}
const bossOf = (w: World): Enemy => w.enemies.find((e) => e.type === 'outage')!;
/** 등장까지 돌린다 */
function begin(seed: number, people = 1, set?: (w: World) => void): { w: World; ps: Player[]; p: Player; boss: Enemy } {
  const r = eve(seed, people);
  set?.(r.w);
  step(r.w, DT);
  step(r.w, DT);
  return { ...r, boss: bossOf(r.w) };
}
/** 졸개 없이 seconds 초 */
function run(w: World, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    w.spawnCd = 1e9;
    w.enemies = w.enemies.filter((e) => e.type === 'outage');
    each?.();
    step(w, DT);
  }
}

test('전면 장애는 28:00 에 두 스테이지 모두에서 그 분의 보스 대신 온다. 체력은 500 × 레벨이고 지하실은 다른 적처럼 1.2배다', () => {
  for (const stage of STAGE_IDS) {
    const { w } = eve(1);
    w.stage = stage;
    step(w, DT);
    assert.equal(bossOf(w), undefined, '27:59.95');
    step(w, DT);
    assert.equal(w.time, FINALE_TIME);
    const bosses = w.enemies.filter((e) => ENEMIES[e.type].boss);
    assert.deepEqual(bosses.map((e) => e.type), ['outage'], stage);
    const hp = 500 * 50 * (stage === 'basement' ? 1.2 : 1);
    assert.deepEqual([bosses[0]!.hp, bosses[0]!.maxHp, bosses[0]!.phase, w.finale.at], [hp, hp, 0, FINALE_TIME]);
    assert.deepEqual(bosses[0]!.chest, [3, 0, 0, 0]);
    // 29분에도 웨이브 표의 보스는 오지 않는다
    assert.ok(STAGES[stage].waves[29]!.boss);
    w.tick = 29 * 1200 - 1;
    step(w, DT);
    assert.deepEqual(w.enemies.filter((e) => ENEMIES[e.type].boss).map((e) => e.type), ['outage'], `${stage} 29분`);
  }
});

test('전면 장애의 체력: 저주를 곱하고, 함께 하면 사람마다 60%씩 는다. 몫은 저마다의 레벨로 센다', () => {
  const cursed = begin(2, 1, (w) => [...w.players.values()].forEach((p) => (p.up = { prod_hotfix: 1 })));
  assert.ok(Math.abs(cursed.boss.hp - 25_000 * curseOf(cursed.p)) < 1e-6 && curseOf(cursed.p) > 1);
  for (const [people, mult] of [[2, 1.6], [4, 2.8]] as const) assert.ok(Math.abs(begin(2, people).boss.hp - 25_000 * mult) < 1e-6, `${people}명`);
  const mixed = begin(2, 2, (w) => ([...w.players.values()][1]!.level = 10));
  assert.ok(Math.abs(mixed.boss.hp - 500 * (50 + 0.6 * 10)) < 1e-6, '막 들어온 사람이 있어도 혼자일 때보다 약해지지 않는다');
});

test('싸우는 동안 졸개는 최소의 0.4배까지만 채우고 더 쌓이지 않는다. 쓰러뜨리면 보통 웨이브가 돌아온다', () => {
  const { w, p, boss } = begin(3);
  const min = STAGES.office.waves[28]!.min;
  assert.equal(w.enemies.length, Math.round(min * FINALE.mobs) + 1, '최소의 0.4배와 보스');
  for (let i = 0; i < 400; i++) step(w, DT);
  assert.ok(w.enemies.length <= min * FINALE.mobs * 1.2 + 4, `${w.enemies.length}마리`);
  boss.phase = 2;
  boss.hp = 1;
  damage(w, boss, 10, p);
  for (let i = 0; i < 6; i++) step(w, DT);
  assert.ok(w.enemies.length >= min, `쓰러뜨린 뒤 ${w.enemies.length}마리`);
});

test('1초에 최대 체력의 2.5%까지만 깎인다. 때리는 사람이 넷이어도 방 전체에 하나다', () => {
  const { w, ps, boss } = begin(4, 4);
  const max = boss.maxHp!;
  // 1초의 첫 틱에 맞춘다
  while (w.tick % 20 !== 0) run(w, DT);
  for (let sec = 1; sec <= 5; sec++) {
    run(w, 1, () => {
      for (const p of ps) damage(w, boss, max, p);
    });
    assert.ok(Math.abs(max - boss.hp - max * FINALE.cap * sec) < max * 1e-6, `${sec}초: ${(100 * (max - boss.hp)) / max}%`);
  }
});

test('단계: 체력 2/3 과 1/3 에서 바뀐다. 그때 1.5초 다치지 않고, 제 구역을 거두고, 둘레 150px 의 졸개만 치운다', () => {
  const { w, p, boss } = begin(5);
  const max = boss.maxHp!;
  for (const phase of [1, 2]) {
    const floor = max * (1 - phase / 3);
    boss.hp = floor + 1;
    boss.immune = undefined;
    run(w, 1); // 상한의 1초를 새로
    damage(w, boss, max, p);
    assert.ok(Math.abs(boss.hp - floor) < 1e-6, '단계의 경계를 넘겨 깎지 않는다');
    damage(w, boss, max, p);
    assert.ok(Math.abs(boss.hp - floor) < 1e-6);
    const near = spawnEnemy(w, 'tech_debt', p, boss.x + 100, boss.y);
    const far = spawnEnemy(w, 'tech_debt', p, boss.x + 200, boss.y);
    const other = spawnEnemy(w, 'mainframe', p, boss.x + 60, boss.y);
    addHazard(w, { kind: 'blast', x: boss.x, y: boss.y, r: 30, warn: 40, live: 1, power: 1, by: boss.id, from: 'outage' });
    const loose = addHazard(w, { kind: 'pool', x: boss.x, y: boss.y, r: 30, warn: 40, live: 1, power: 1 })!;
    const kills = p.kills;
    w.spawnCd = 1e9;
    step(w, DT);
    assert.equal(boss.phase, phase);
    assert.deepEqual([near, far, other].map((e) => w.enemies.includes(e)), [false, true, true]);
    assert.deepEqual(w.hazards.filter((h) => h.by === boss.id), []);
    assert.ok(w.hazards.includes(loose));
    assert.equal(p.kills, kills);
    let safe = 0;
    for (; safe < 60; safe++) {
      damage(w, boss, 5, p);
      if (boss.hp < floor - 1e-6) break;
      assert.ok(!w.hazards.some((h) => h.by === boss.id), '무적인 동안에는 공격하지 않는다');
      run(w, DT);
    }
    assert.equal(safe, FINALE.immune / DT, '1.5초');
  }
});

test('원인: 6초 뒤 처음, 주우면 10초 뒤 다음. 맵에 하나, 사람에게서 140px. 닿으면 12%를 깎고 1초 멈추고 준비하던 공격을 거둔다', () => {
  const { w, p, boss } = begin(6);
  const max = boss.maxHp!;
  const cause = (): World['items'][number] | undefined => w.items.find((it) => it.kind === 'cause');
  run(w, 5.9);
  assert.equal(cause(), undefined);
  run(w, 0.1);
  assert.ok(Math.abs(Math.hypot(cause()!.x - p.x, cause()!.y - p.y) - 140) < 1e-6);
  assert.equal(buildSnapshot(w, p.id)!.i.length, 1, '어디 있는지 모두에게 보낸다');
  run(w, 15);
  assert.equal(w.items.filter((it) => it.kind === 'cause').length, 1, '맵에 하나');
  // 줍는 범위가 넓어도 닿아야 한다
  p.up = { npm_install: 5 };
  const it = cause()!;
  p.x = it.x + CAUSE_REACH + 1;
  p.y = it.y;
  run(w, DT);
  assert.ok(cause());
  const bolt = addHazard(w, { kind: 'blast', x: p.x + 500, y: p.y, r: 30, warn: 40, live: 1, power: 1, by: boss.id, from: 'outage' })!;
  p.x = it.x;
  run(w, DT);
  assert.equal(cause(), undefined);
  assert.ok(Math.abs(max - boss.hp - max * 0.12) < 1e-6);
  const [x, y] = [boss.x, boss.y];
  run(w, 0.95);
  assert.deepEqual([boss.x, boss.y], [x, y], '1초 멈춘다');
  assert.ok(!w.hazards.includes(bolt));
  run(w, 9);
  assert.equal(cause(), undefined);
  run(w, 0.1);
  assert.ok(cause(), '10초 뒤 다음');
});

test('원인: 단계의 경계를 넘겨 깎지 않고, 이것만으로 쓰러뜨리지는 못하고, 무적인 동안에는 줍지 않고 남는다. 멀어지면 따라온다', () => {
  const { w, p, boss } = begin(7);
  const max = boss.maxHp!;
  const put = (): void => void (w.items = [{ id: w.nextId++, kind: 'cause', x: p.x, y: p.y, ttl: Infinity }]);
  boss.hp = max * 0.7;
  put();
  run(w, DT);
  assert.ok(Math.abs(boss.hp - (max * 2) / 3) < 1e-6, '경계에서 멈춘다');
  run(w, DT);
  assert.equal(boss.phase, 1);
  put();
  run(w, 1);
  assert.equal(w.items.length, 1, '헛되이 쓰지 않게 남겨 둔다');
  run(w, 1);
  assert.equal(w.items.length, 0);
  assert.ok(Math.abs(boss.hp - max * (2 / 3 - 0.12)) < 1e-6);
  boss.phase = 2;
  boss.hp = max * 0.05;
  put();
  run(w, DT);
  assert.equal(boss.hp, 1);
  assert.equal(w.outageDown, null);

  w.items = [{ id: w.nextId++, kind: 'cause', x: p.x + 600, y: p.y, ttl: Infinity }];
  run(w, DT);
  assert.equal(w.items.length, 1);
  assert.ok(Math.abs(Math.hypot(w.items[0]!.x - p.x, w.items[0]!.y - p.y) - 140) < 1);
});

test('쓰러뜨리면 졸개가 모두 사라지고(처치 수는 그대로), 예고 공격이 걷히고, 경험치가 저마다 가까운 사람에게 끌려오고, 상자가 남는다', () => {
  const { w, ps, boss } = begin(8, 2);
  const [a, b] = ps as [Player, Player];
  a.x = -300;
  b.x = 300;
  a.y = b.y = 0;
  const left = spawnEnemy(w, 'spaghetti', a, 400, 0);
  left.chest = [1, 0, 0, 0];
  addHazard(w, { kind: 'pool', x: 0, y: 0, r: 30, warn: 1, live: 100, power: 1 });
  addHazard(w, { kind: 'ball', x: 0, y: 0, r: 5, len: 100, warn: 0, live: 100, power: 1, by: boss.id });
  w.items.push({ id: w.nextId++, kind: 'cause', x: 0, y: 0, ttl: Infinity });
  w.gems = [{ id: w.nextId++, x: -500, y: 0, v: 1 }, { id: w.nextId++, x: 900, y: 0, v: 1 }];
  boss.x = 100;
  boss.y = 0;
  boss.phase = 2;
  boss.hp = 5;
  const kills = a.kills;
  damage(w, boss, 100, a);
  assert.equal(w.outageDown, w.time);
  assert.equal(a.kills, kills + 1);
  assert.ok(w.enemies.every((e) => e.hp <= 0));
  assert.equal(w.hazards.length, 0);
  assert.deepEqual(w.items.map((it) => [it.kind, it.x]), [['chest', 100], ['chest', 400]], '전면 장애의 상자와, 남아 있던 보스의 상자');
  assert.deepEqual(w.gems.map((g) => [g.x, g.to, g.hold]), [[-500, a.id, true], [900, b.id, true], [100, b.id, true]]);
});

test('이긴 판은 정확히 1800초에 이긴 채로 끝난다: 그 틱에는 아무도 다치지 않고 월요일 아침도 오지 않는다', () => {
  const { w, p, boss } = begin(9);
  boss.phase = 2;
  boss.hp = 1;
  damage(w, boss, 1, p);
  w.tick = Math.round(STAGE_TIME / DT) - 2;
  p.hp = 1;
  w.events.length = 0;
  w.spawnCd = 1e9;
  w.wave = 29;
  step(w, DT);
  assert.deepEqual([w.over, w.won], [false, false]);
  addHazard(w, { kind: 'blast', x: p.x, y: p.y, r: 50, warn: 1, live: 1, power: 99 });
  step(w, DT);
  assert.deepEqual([w.over, w.won, w.time, p.alive, p.hp], [true, true, STAGE_TIME, true, 1]);
  assert.deepEqual(w.events, [{ type: 'over' }]);
  assert.ok(!w.enemies.some((e) => e.type === 'monday'));
  step(w, DT);
  assert.deepEqual([w.time, w.events.length], [STAGE_TIME, 1], '한 번만 끝난다');
});

test('화면이 보는 30:00: 적이 치워진 장면부터 30:00 이다. 이긴 판은 29:59 가 마지막 장면이다 (반올림해 먼저 넘어가지 않는다)', () => {
  for (const win of [false, true]) {
    const { w, p, boss } = begin(11);
    if (win) {
      boss.phase = 2;
      boss.hp = 1;
      damage(w, boss, 1, p);
    }
    w.tick = Math.round(STAGE_TIME / DT) - 6;
    w.wave = 29;
    w.spawnCd = 1e9;
    let late = 0;
    for (let i = 0; i < 10; i++) {
      step(w, DT);
      if (w.over) break;
      const seen = new SnapshotDecoder().decode(new SnapshotEncoder().encode(buildSnapshot(w, p.id)!))!;
      assert.equal(seen.time, Math.floor(w.tick / 2) / 10);
      if (seen.time < STAGE_TIME) continue;
      late++;
      assert.deepEqual([seen.e.length, seen.b.length], [0, 0]);
    }
    assert.equal(late, win ? 0 : 5);
  }
});

test('전면 장애는 밀리지도 얼지도 않고, 지우는 무기(git clean, rm -rf)에 지워지지 않는다', () => {
  for (const id of ['git_clean', 'rm_rf', 'firewall', 'code_freeze'] as const) {
    const { w, p, boss } = begin(10);
    p.up = { [id]: 1 };
    boss.brain!.next = 1e9;
    boss.x = p.x + 60;
    boss.y = p.y;
    for (let i = 0; i < 40; i++) {
      p.cd[id] = 0;
      p.freezeDir = 2;
      const x = boss.x;
      setInput(w, p.id, 0, 0);
      run(w, DT);
      assert.ok(boss.x <= x && boss.frozen === 0, id);
    }
    assert.ok(boss.hp > boss.maxHp! * 0.9, id);
  }
});

/** 레벨업을 앞둔 채로 전면 장애를 쓰러뜨린 판. at 을 주면 그 시각(초)으로 옮긴 뒤에 쓰러뜨린다. 경험치는 첫 레벨업을 하고도 남을 만큼 발밑에 둔다 */
function winWith(seed: number, solo: boolean, at?: number): { w: World; p: Player } {
  const { w, p, boss } = begin(seed, 1, (w) => (w.solo = solo));
  if (at !== undefined) {
    w.tick = Math.round(at / DT);
    w.time = w.tick * DT;
    w.wave = Math.floor(w.time / 60);
  }
  p.up = { console_log: 1 };
  p.level = 3;
  p.xp = 0;
  p.xpNext = 35;
  boss.phase = 2;
  boss.hp = 1;
  boss.immune = undefined;
  boss.x = p.x + 400; // 상자는 멀리: 상자 창과 섞이지 않게
  damage(w, boss, 10, p);
  w.gems = [{ id: w.nextId++, x: p.x + 5, y: p.y, v: 100 }];
  assert.equal(w.outageDown, w.time);
  return { w, p };
}

test('이긴 장면: 혼자 하는 판은 3초 동안 레벨업 창을 미뤘다가, 더 줍지 않아도 모두 이어서 띄운다. 함께 하는 판은 미루지 않는다', () => {
  const { w, p } = winWith(20, true);
  let held = 0;
  run(w, WIN_SCENE_SECONDS - DT, () => void (p.offers === null && held++));
  assert.equal(held, Math.round(WIN_SCENE_SECONDS / DT) - 1, '장면 동안에는 창이 없고 월드도 멈추지 않는다');
  assert.deepEqual([p.level, p.offers, p.xp], [3, null, 100], '경험치는 그대로 모아 둔다');
  assert.deepEqual(w.events.filter((ev) => ev.type === 'offers'), []);
  run(w, DT);
  assert.ok(Math.abs(w.time - w.outageDown! - WIN_SCENE_SECONDS) < 1e-6);
  assert.deepEqual([p.level, p.offerKind, p.offers === null], [4, 'up', false], '3초가 지난 틱에 뜬다');
  assert.ok(pickOffer(w, p.id, 0));
  assert.equal(p.level, 5, '남은 레벨도 이어서');

  const coop = winWith(20, false);
  run(coop.w, DT);
  assert.ok(coop.p.offers !== null, '함께 하는 판');
});

test('이긴 장면이 30:00 에 걸리면 마지막 틱에 띄워, 모은 레벨이 결과에서 빠지지 않는다. 창을 고르고 나면 이긴 채로 끝난다', () => {
  const { w, p } = winWith(21, true, STAGE_TIME - 1);
  run(w, 1 - 2 * DT);
  assert.equal(p.offers, null);
  run(w, DT);
  assert.ok(p.offers !== null && !w.over && Math.abs(w.time - (STAGE_TIME - DT)) < 1e-6);
  while (p.offers !== null) assert.ok(pickOffer(w, p.id, 0));
  assert.equal(p.level, 5);
  run(w, DT);
  assert.deepEqual([w.won, w.over, w.time], [true, true, STAGE_TIME]);
});

test('이긴 장면 동안 쓰러지면 창은 뜨지 않는다. 그동안 주운 상자의 창이 떠 있으면 월드가 멈춰 있어 겹치지 않는다', () => {
  const dead = winWith(22, true);
  run(dead.w, 1);
  dead.p.hp = 0;
  dead.p.alive = false;
  for (let i = 0; i < 100; i++) step(dead.w, DT);
  assert.deepEqual([dead.p.offers, dead.p.level, dead.w.over], [null, 3, true]);

  const { w, p } = winWith(23, true);
  run(w, 1);
  p.up = { console_log: 1 };
  w.items = [{ id: w.nextId++, kind: 'chest', x: p.x, y: p.y, ttl: Infinity, chest: [1, 0, 0, 0] }];
  run(w, DT);
  assert.ok(p.opening > 0 && p.offers === null);
  const tick = w.tick;
  run(w, 2);
  assert.deepEqual([w.tick, p.offers], [tick, null], '창을 보는 동안에는 3초도 흐르지 않는다');
  assert.ok(closeChest(w, p.id));
  for (let i = 0; i < 60 && p.offers === null; i++) run(w, DT);
  assert.ok(p.offers !== null && Math.abs(w.time - w.outageDown! - WIN_SCENE_SECONDS) < 1e-6);
});
