/** 장애 회고(1.2.0)의 자료: 무기별 피해의 합, 쓰러진 원인, 마지막 10초, 분마다 처치, 진화와 결정의 시각 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ADR_IDS,
  DEALT_IDS,
  DT,
  ENEMY_IDS,
  EVOLUTIONS,
  HAZARD_KINDS,
  PASSIVE_IDS,
  UPGRADES,
  WEAPON_IDS,
  addPlayer,
  createWorld,
  maxHpOf,
  noteDealt,
  noteHurt,
  openAdr,
  pickOffer,
  postmortemOf,
  setInput,
  sfc32,
  spawnEnemy,
  step,
  type AdrId,
  type DealtId,
  type Enemy,
  type Player,
  type UpgradeId,
  type World,
} from './index';

/** 한 번이라도 월드에 들어온 적을 모두 기억하는 배열 (filter 로 새로 만들어도 이어진다) */
const known = new Map<Enemy, number>();
class Tracked extends Array<Enemy> {
  override push(...list: Enemy[]): number {
    for (const e of list) known.set(e, e.maxHp ?? e.hp);
    return super.push(...list);
  }
}
const sum = (p: Player): number => Object.values(p.log.dealt).reduce((a, b) => a + b, 0);

test('무기별 피해의 합 = 적에게서 실제로 깎인 체력의 합 (무작위 빌드·결정·사람 수, 진화·git clean·포크·물결까지)', () => {
  const used = new Set<string>();
  for (let seed = 1; seed <= 36; seed++) {
    known.clear();
    const rnd = sfc32(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)]!;
    const w = createWorld(seed);
    w.enemies = new Tracked();
    const ps = Array.from({ length: 1 + (seed % 3) }, (_, i) => addPlayer(w, `p${i}`));
    for (const [i, p] of ps.entries()) {
      p.xpNext = 1e12;
      p.joined = Infinity;
      p.level = 20;
      p.up = {};
      // 모든 무기가 한 번은 돌게 차례로, 나머지는 무작위로
      for (let k = 0; k < 5; k++) {
        const u = k < 2 ? WEAPON_IDS[(seed * 4 + i * 2 + k) % WEAPON_IDS.length]! : pick(WEAPON_IDS);
        p.up[u] = 1 + Math.floor(rnd() * UPGRADES[u].max);
      }
      p.up[pick(PASSIVE_IDS)] = 2;
      p.adr = [ADR_IDS[(seed + i) % ADR_IDS.length]!, 'event_queue', 'gc'].filter((a, k, l) => l.indexOf(a) === k) as AdrId[];
    }
    // 얼마 뒤 상자 하나로 진화도 섞는다
    const evo = EVOLUTIONS[seed % EVOLUTIONS.length]!;
    for (const f of evo.from) ps[0]!.up[f] = UPGRADES[f].max;
    if (evo.with) ps[0]!.up[evo.with] = 1;
    w.items.push({ id: w.nextId++, kind: 'chest', x: ps[0]!.x, y: ps[0]!.y, ttl: 99, chest: [1, 0, 0, 0] });
    const boss = spawnEnemy(w, seed % 2 ? 'boss_bug' : 'god_class', ps[0]!, ps[0]!.x + 60, ps[0]!.y);
    boss.chest = [1, 0, 0, 0];
    let lost = 0;
    for (let i = 0; i < 20 * 25; i++) {
      for (const p of ps) {
        p.hp = maxHpOf(p) * (seed % 4 ? 1 : 0.4);
        p.iframe = 1;
        if (i % 9 === 0) setInput(w, p.id, rnd() * 2 - 1, rnd() * 2 - 1);
        for (const u of ['git_clean', 'rm_rf'] as const) if ((p.cd[u] ?? 0) > 6) p.cd[u] = 6;
      }
      if (i % 20 === 0) for (let k = 0; k < 10; k++) spawnEnemy(w, pick(['bug', 'typo', 'tech_debt', 'null_ptr'] as const), pick(ps), ps[0]!.x + rnd() * 200 - 100, ps[0]!.y + rnd() * 200 - 100);
      step(w, DT);
      for (const [e, was] of known) {
        const now = Math.max(0, e.hp);
        // 수명이 다해 사라진 것(버그 떼)은 누가 깎은 것이 아니다
        if (!(now === 0 && e.life < 0)) lost += was - now;
        if (now === 0) known.delete(e);
        else known.set(e, now);
      }
    }
    const total = ps.reduce((a, p) => a + sum(p), 0);
    assert.ok(lost > 1000 && Math.abs(total - lost) < lost * 1e-9 + 1e-6, `씨앗 ${seed}: 회고 ${total} ≠ 깎인 체력 ${lost}`);
    for (const p of ps) for (const [id, hp] of Object.entries(p.log.dealt)) assert.ok(hp > 0 && (DEALT_IDS as readonly string[]).includes(id)), used.add(id);
    // 분마다 처치의 합 = 처치 수
    for (const p of ps) assert.equal(p.log.pace.reduce((a, b) => a + b, 0), p.kills);
  }
  const silent = DEALT_IDS.filter((id) => !used.has(id) && id !== 'two_factor' && id !== 'security_key');
  assert.deepEqual(silent, [], '한 번도 세지 못한 것 (방패 반격 둘은 맞아야 나간다)');
});

const quiet = (seed: number): { w: World; p: Player } => {
  const w = createWorld(seed);
  w.tick = 1;
  w.itemCd = w.magnetCd = 1e9;
  const p = addPlayer(w, 'a');
  p.xpNext = 1e12;
  p.joined = Infinity;
  p.up = {};
  return { w, p };
};
function tick(w: World, keep: Enemy[] = []): void {
  w.enemies = keep.filter((e) => e.hp > 0);
  w.wave = Math.floor((w.time + DT) / 60);
  w.pending = [];
  w.spawnCd = 1e9;
  step(w, DT);
}

test('남은 체력까지만 센다: 1 남은 버그를 크게 때려도 1 이다', () => {
  const { w, p } = quiet(1);
  p.up = { debugger: 1 };
  const e = spawnEnemy(w, 'bug', p, p.x + 20, p.y);
  e.hp = 1;
  for (let i = 0; i < 10 && e.hp > 0; i++) tick(w, [e]);
  assert.deepEqual([p.log.dealt, p.kills], [{ debugger: 1 }, 1]);
});

test('원인: 마지막으로 체력을 깎은 한 대. 방패가 막은 것은 세지 않고, 받은 피해는 방어를 빼고 남은 체력까지만', () => {
  const { w, p } = quiet(2);
  p.up = { test_coverage: 2 };
  const bug = spawnEnemy(w, 'merge_conflict', p, p.x, p.y);
  tick(w, [bug]);
  const first = p.log.taken;
  assert.ok(first > 0 && Math.abs(maxHpOf(p) - p.hp - first) < 1e-9);
  p.iframe = 0;
  p.charges = 1;
  tick(w, [spawnEnemy(w, 'god_class', p, p.x, p.y)]);
  assert.deepEqual([p.log.taken, p.log.last!.enemy], [first, 'merge_conflict']);
  p.iframe = 0;
  p.hp = 3;
  tick(w, [spawnEnemy(w, 'god_class', p, p.x, p.y)]);
  assert.equal(p.alive, false);
  assert.equal(p.log.taken, first + 3);
  const r = postmortemOf(w, p)!;
  assert.deepEqual(r.killer, [ENEMY_IDS.indexOf('god_class'), 0]);
  // 위험 구역에 쓰러졌으면 그 종류, 주인이 없으면(장애 알림) -1
  noteHurt(w, p, { power: 9, enemy: null, how: 'blast' }, 1);
  assert.deepEqual(postmortemOf(w, p)!.killer, [-1, HAZARD_KINDS.indexOf('blast') + 1]);
  noteHurt(w, p, { power: 9, enemy: 'boss_bug', how: 'lane' }, 1);
  assert.deepEqual(postmortemOf(w, p)!.killer, [ENEMY_IDS.indexOf('boss_bug'), HAZARD_KINDS.indexOf('lane') + 1]);
  // 살아서 끝났으면(이긴 판, 서버 배포) 원인이 없다
  p.alive = true;
  assert.equal('killer' in postmortemOf(w, p)!, false);
});

test('마지막 10초: 쓰러진 사람은 쓰러진 때부터, 산 사람은 판이 끝난 때부터 거꾸로 센다', () => {
  const { w, p } = quiet(3);
  const hurt = (time: number, hp: number): void => {
    w.time = time;
    noteHurt(w, p, { power: hp, enemy: 'bug', how: 'touch' }, hp);
  };
  hurt(50, 40);
  hurt(60, 7);
  hurt(60.1, 5);
  hurt(69.9, 3);
  assert.ok(p.log.recent.length <= 3, '지난 것은 버린다');
  w.time = 75;
  assert.deepEqual([postmortemOf(w, p)!.lastTen, postmortemOf(w, p)!.taken], [3, 55], '살아 있다: 65초부터');
  p.alive = false;
  w.time = 300;
  assert.equal(postmortemOf(w, p)!.lastTen, 15, '쓰러졌다: 59.9초부터 (동료가 5분까지 버텨도)');
});

test('분마다 처치: 판의 분만큼 0 으로 채우고, 30분 뒤의 것은 마지막 칸에', () => {
  const { w, p } = quiet(4);
  p.up = { rm_rf: 1 };
  const at = (time: number, n: number): void => {
    w.tick = Math.round(time / DT);
    w.time = time;
    w.overtime = true;
    w.reaperCd = 1e9;
    p.cd.rm_rf = 0;
    tick(w, Array.from({ length: n }, () => spawnEnemy(w, 'bug', p, p.x + 100, p.y)));
  };
  at(30, 2);
  at(200, 3);
  assert.deepEqual(postmortemOf(w, p)!.pace, [2, 0, 0, 3]);
  w.time = 400;
  assert.deepEqual(postmortemOf(w, p)!.pace, [2, 0, 0, 3, 0, 0, 0]);
  at(1790, 4);
  at(1805, 5);
  const { pace } = postmortemOf(w, p)!;
  assert.deepEqual([pace.length, pace[29], pace.reduce((a, b) => a + b, 0), p.kills], [30, 9, 14, 14]);
});

test('회고 한 장: 많은 것부터, 진화와 결정은 일어난 순서로, 크기는 600바이트 안. 한 틱도 돌지 않은 판에는 없다', () => {
  const fresh = createWorld(5);
  assert.equal(postmortemOf(fresh, addPlayer(fresh, 'x')), undefined);
  const { w, p } = quiet(5);
  p.up = { regex: 8, cdn: 1 };
  w.time = 130;
  openAdr(w, p, 1, ['gc', 'yolo', 'tdd']);
  pickOffer(w, p.id, 1);
  w.tick = 4000;
  w.items = [{ id: 1, kind: 'chest', x: p.x, y: p.y, ttl: 9, chest: [1, 0, 0, 0] }];
  tick(w);
  const r = postmortemOf(w, p)!;
  assert.deepEqual([r.evo, r.adr], [[[WEAPON_IDS.indexOf('grep_r'), 200]], [[ADR_IDS.indexOf('yolo'), 130]]]);
  assert.ok(!('outage' in r));
  w.finale.at = 1680;
  assert.deepEqual(postmortemOf(w, p)!.outage, [1680, 0]);
  w.outageDown = 1747.4;
  assert.deepEqual(postmortemOf(w, p)!.outage, [1680, 1747]);
  // 가장 큰 판: 무기 6칸이 모두 진화해 재료까지 열둘, 결정 넷, 30분
  for (const e of EVOLUTIONS.slice(0, 6)) {
    for (const id of [e.id, ...e.from] as DealtId[]) noteDealt(p, id, 1_234_567);
    p.log.evo.push([e.id, 999]);
  }
  noteDealt(p, 'event_queue', 88_888.4);
  noteDealt(p, 'gc', 0.2);
  p.log.adr = (['yolo', 'gc', 'tdd', 'micro'] as const).map((id) => [id, 1200]);
  p.log.pace = Array.from({ length: 30 }, () => 1234);
  w.time = 1800;
  const big = postmortemOf(w, p)!;
  assert.ok(JSON.stringify(big).length < 600, `${JSON.stringify(big).length}바이트`);
  for (let i = 1; i < big.dealt.length; i++) assert.ok(big.dealt[i - 1]![1] >= big.dealt[i]![1]);
  assert.ok(big.dealt.every(([i, hp]) => DEALT_IDS[i] !== undefined && Number.isInteger(hp) && hp > 0), '반올림해서 0 인 것은 뺀다');
  assert.ok(big.dealt.some(([i]) => DEALT_IDS[i] === 'event_queue') && !big.dealt.some(([i]) => DEALT_IDS[i] === 'gc'));
});

test('세는 것은 판을 바꾸지 않는다: 기록을 지우며 돌려도 똑같이 흘러간다', () => {
  const play = (wipe: boolean): string => {
    const w = createWorld(77);
    const p = addPlayer(w, 'a');
    p.up = { regex: 4, hotfix: 3, canary: 2 } satisfies Partial<Record<UpgradeId, number>>;
    for (let i = 0; i < 20 * 60; i++) {
      p.hp = maxHpOf(p);
      if (p.offers) pickOffer(w, p.id, 0);
      if (wipe) p.log = { dealt: {}, taken: 0, recent: [], last: null, pace: [], evo: [], adr: [] };
      setInput(w, p.id, Math.cos(i / 50), Math.sin(i / 50));
      step(w, DT);
    }
    return JSON.stringify([w.enemies.map((e) => [e.id, e.x, e.y, e.hp]), p.kills, p.x, p.level, w.nextId]);
  };
  assert.equal(play(true), play(false));
});
