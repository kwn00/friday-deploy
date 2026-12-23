/** 1.2.0 의 결정(ADR): 언제 묻고 무엇을 뽑는지, 카드마다 켬/끔의 수치, 상태를 보는 카드가 멈춘 시간으로 악용되지 않는지 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ADRS,
  ADR_CHOICES,
  ADR_IDS,
  ADR_NUMBERS as N,
  ADR_PETS,
  ADR_PIERCING,
  ADR_TIMES,
  CHARACTER_IDS,
  DT,
  ENEMIES,
  EVOLUTIONS,
  MAX_ZONES,
  OFFER_TIMEOUT,
  OVERTIME_PAY_MAX,
  REVIVE_SHIELD_SECONDS,
  UPGRADES,
  WEAPON_IDS,
  WEAPON_SLOTS,
  addPlayer,
  adrMight,
  buildSnapshot,
  canReroll,
  createWorld,
  effectiveStats,
  maxHpOf,
  mightOf,
  newAdrState,
  openAdr,
  pickOffer,
  pickedAdrs,
  rerollOffers,
  setInput,
  sfc32,
  spawnEnemy,
  standUp,
  step,
  weaponSlotsOf,
  weaponStats,
  type AdrId,
  type AdrState,
  type Enemy,
  type EnemyId,
  type HasUpgrades,
  type Player,
  type UpgradeId,
  type WeaponDef,
  type WeaponId,
  type World,
} from './index';
import { dropChest } from './combat';

const enemy = (id: number, x: number, y: number, hp = 1e9, type: EnemyId = 'merge_conflict'): Enemy => ({
  id, type, x, y, hp, spd: 0, frozen: 0, kbTaken: 0, resFreeze: ENEMIES[type].resFreeze, kbTime: 0, kbMult: 0, vx: 0, vy: 0, life: 0, hit: false,
});

/** 아무것도 저절로 생기지 않는 판. 무기는 up 에 적은 것만 */
function quiet(seed: number, players = 1, up: Partial<Record<UpgradeId, number>> = {}): { w: World; ps: Player[]; p: Player } {
  const w = createWorld(seed);
  w.tick = 1; // 첫 선물은 첫 틱에만 놓인다
  w.itemCd = w.magnetCd = 1e9;
  const ps = Array.from({ length: players }, (_, i) => addPlayer(w, `p${i}`));
  for (const p of ps) {
    p.xpNext = 1e12;
    p.up = { ...up };
  }
  return { w, ps, p: ps[0]! };
}
/** 놓아 둔 적만 남긴 채 한 틱 */
function tick(w: World, keep: Enemy[] = []): void {
  w.enemies = keep.filter((e) => e.hp > 0);
  w.wave = Math.floor((w.time + DT) / 60);
  w.pending = [];
  w.spawnCd = 1e9;
  step(w, DT);
}
const run = (w: World, seconds: number, keep: Enemy[] = []): void => {
  for (let i = 0; i < Math.round(seconds / DT); i++) tick(w, keep);
};
/** 결정 id 를 고른 사람 (창을 거쳐서) */
function take(w: World, p: Player, ...ids: AdrId[]): void {
  for (const id of ids) {
    openAdr(w, p, p.adrNo + 1, [id]);
    assert.ok(pickOffer(w, p.id, 0));
  }
}
const jump = (w: World, time: number): void => {
  w.tick = Math.round(time / DT);
  w.time = w.tick * DT;
};

/* ───────────── 언제, 무엇을 묻나 ───────────── */

test('2·5·12·20분에 하나씩, 모두 네 번 묻는다. 같은 결정은 다시 나오지 않는다', () => {
  assert.deepEqual([...ADR_TIMES], [120, 300, 720, 1200]);
  const { w, p } = quiet(1);
  const asked: [number, number][] = [];
  for (const at of ADR_TIMES) {
    jump(w, at - 0.2);
    p.iframe = 1e9;
    run(w, 1);
    asked.push([p.adrNo, Math.round(w.time)]);
    assert.equal(p.offerKind, 'adr');
    assert.deepEqual(p.offers, []);
    assert.equal(w.paused, true, '혼자면 멈춘다');
    assert.equal(p.adrOffers.length, ADR_CHOICES);
    assert.equal(new Set(p.adrOffers).size, ADR_CHOICES);
    for (const id of p.adrOffers) assert.ok(!p.adr.includes(id), `${id} 는 이미 골랐다`);
    assert.ok(pickOffer(w, p.id, 2));
    run(w, 3);
    assert.equal(p.offers, null, '한 번만 묻는다');
  }
  assert.deepEqual(asked, [[1, 120], [2, 300], [3, 720], [4, 1200]]);
  assert.equal(new Set(p.adr).size, 4);
  jump(w, 1700);
  run(w, 5);
  assert.equal(p.offers, null);
});

test('다른 창이 떠 있거나 쓰러져 있으면 기다렸다가, 지난 것까지 차례로 묻는다. 도중에 들어온 사람에게는 들어온 뒤의 것만', () => {
  const { w, ps } = quiet(2, 3);
  const [a, b, c] = ps as [Player, Player, Player];
  for (const p of ps) p.iframe = 1e9;
  jump(w, 119);
  a.offers = ['coffee'];
  a.offerKind = 'up';
  b.alive = false;
  c.opening = 1; // 상자 창 (함께 하기에는 없지만 규칙은 같다)
  run(w, 2);
  assert.deepEqual([a.offers, a.adrDue, b.adrDue, b.offers], [['coffee'], [1], [1], null]);
  // c 는 상자 창이 닫힌 뒤에
  assert.deepEqual([c.opening, c.offerKind, c.adrNo], [0, 'adr', 1]);
  assert.ok(pickOffer(w, a.id, 0));
  tick(w);
  assert.deepEqual([a.offerKind, a.adrNo], ['adr', 1], '강화를 고르고 나면 뜬다');
  assert.ok(pickOffer(w, a.id, 0) && pickOffer(w, c.id, 0));
  // 5분까지 쓰러져 있다가 일어나면 1번과 2번이 차례로
  jump(w, 300);
  tick(w);
  assert.deepEqual([b.adrDue, b.offers], [[1, 2], null]);
  standUp(w, b);
  run(w, REVIVE_SHIELD_SECONDS - 0.1);
  assert.deepEqual([b.offers, b.adrDue], [null, [1, 2]], '일어난 직후의 무적이 도는 동안에는 묻지 않는다: 빠져나올 시간이다');
  run(w, 0.15);
  assert.deepEqual([b.adrNo, b.adrDue], [1, [2]]);
  b.iframe = 1e9;
  assert.ok(pickOffer(w, b.id, 0));
  tick(w);
  assert.deepEqual([b.adrNo, b.adrDue, b.offers], [2, [], []]);
  const late = addPlayer(w, 'late');
  late.iframe = 1e9;
  late.xpNext = 1e12;
  run(w, 2);
  assert.deepEqual([late.offers, late.adrDue], [null, []]);
  jump(w, 720);
  tick(w);
  assert.equal(late.adrNo, 3, '들어온 뒤의 것은 묻는다');
  // 몸이 없는 관전자에게는 묻지 않는다
  const ghost = addPlayer(w, 'ghost', true);
  jump(w, 1200);
  tick(w);
  assert.deepEqual([ghost.offers, ghost.adrDue], [null, []]);
});

test('뽑기: 세 장 중 하나는 꼭 아무 빌드나인 카드, 맞는 것을 가진 카드는 더 자주, 첫 장이 늘 같은 종류가 아니다', () => {
  const count = (up: Partial<Record<UpgradeId, number>>): { seen: Record<string, number>; first: number } => {
    const seen: Record<string, number> = {};
    let first = 0;
    for (let s = 0; s < 600; s++) {
      const { w, p } = quiet(1000 + s, 1, up);
      jump(w, 120);
      tick(w);
      const any = p.adrOffers.filter((id) => ADRS[id].fits.length === 0);
      assert.ok(any.length >= 1, p.adrOffers.join());
      if (any.includes(p.adrOffers[0]!)) first++;
      for (const id of p.adrOffers) seen[id] = (seen[id] ?? 0) + 1;
    }
    return { seen, first };
  };
  const plain = count({ hot_reload: 1 });
  const cats = count({ keyboard_cat: 1 });
  for (const id of ADR_IDS) assert.ok(plain.seen[id]! > 30, `${id} 도 나온다 (${plain.seen[id]})`);
  assert.ok(cats.seen.pets! > plain.seen.pets! * 1.7, `고양이가 있으면 동물 정책이 자주: ${plain.seen.pets} → ${cats.seen.pets}`);
  assert.ok(plain.first < 500, `첫 장(시간이 다 되면 골라진다)이 늘 아무 빌드나인 카드는 아니다: ${plain.first}/600`);
});

test('모노레포: 무기가 3개 이하일 때만 나오고, 고르면 무기 칸이 3칸이 된다 (이미 넷이면 하나도 잃지 않는다)', () => {
  const four = { console_log: 1, regex: 1, hotfix: 1, rollback: 1 };
  for (let s = 0; s < 200; s++) {
    const { w, p } = quiet(3000 + s, 1, four);
    p.rerolls = 5;
    jump(w, 120);
    tick(w);
    for (let i = 0; i < 3; i++) {
      assert.ok(!p.adrOffers.includes('monorepo'), '무기가 넷이면 나오지 않는다 (새로고침해도)');
      rerollOffers(w, p.id);
    }
  }
  assert.deepEqual([weaponSlotsOf({}), weaponSlotsOf({ adr: ['monorepo'] })], [WEAPON_SLOTS, 3]);
  // 무기 셋: 레벨업에 새 무기가 나오지 않는다. 넷인 채로 가지게 되어도(있을 수 없는 일) 빼앗지 않는다
  for (const up of [{ console_log: 1, regex: 1, hotfix: 1 }, four]) {
    const { w, p } = quiet(4, 1, up);
    take(w, p, 'monorepo');
    for (let i = 0; i < 40; i++) {
      p.xp = p.xpNext = 5;
      p.x += 1000;
      w.gems = [{ id: w.nextId++, x: p.x, y: p.y, v: 1 }];
      tick(w);
      for (const u of p.offers ?? []) assert.ok(!(WEAPON_IDS as readonly string[]).includes(u) || u in up, `새 무기 ${u}`);
      p.offers = null;
    }
    assert.deepEqual(p.up, up);
  }
});

test('새로고침: 레벨업과 같은 횟수를 쓰고, 지금 카드가 아닌 셋으로 바뀌고, 시간은 처음부터. 20초 뒤에는 첫 장이 골라진다', () => {
  const { w, p } = quiet(5);
  jump(w, 120);
  tick(w);
  p.rerolls = 2;
  const first = [...p.adrOffers];
  run(w, 5);
  assert.ok(p.offerTimer > 4.9);
  assert.ok(canReroll(p) && rerollOffers(w, p.id));
  assert.deepEqual([p.rerolls, p.offerTimer, p.adrNo, p.offerKind], [1, 0, 1, 'adr']);
  assert.equal(p.adrOffers.length, 3);
  for (const id of p.adrOffers) assert.ok(!first.includes(id), `${id} 가 또 나왔다`);
  assert.ok(p.adrOffers.some((id) => ADRS[id].fits.length === 0));
  assert.ok(rerollOffers(w, p.id));
  assert.equal(rerollOffers(w, p.id), false, '횟수를 다 썼다');
  const want = p.adrOffers[0];
  run(w, OFFER_TIMEOUT + 0.1);
  assert.deepEqual([p.adr, p.offers], [[want], null]);
});

test('함께 하기: 고르는 사람만 멈추고, 모두 고르는 중이면 월드가 멈춘다. 창을 고르면 잠깐 무적이다', () => {
  const { w, ps } = quiet(6, 2);
  const [a, b] = ps as [Player, Player];
  jump(w, 120);
  tick(w);
  assert.ok(a.offers && b.offers);
  const at = w.tick;
  run(w, 1);
  assert.equal(w.tick, at, '둘 다 고르는 중');
  assert.ok(pickOffer(w, a.id, 0));
  assert.ok(a.iframe > 0);
  setInput(w, a.id, 1, 0);
  setInput(w, b.id, 1, 0);
  const bx = b.x;
  const ax = a.x;
  run(w, 1);
  assert.ok(w.tick > at && a.x > ax + 50 && b.x === bx, 'b 는 고르는 동안 서 있다');
});

/* ───────────── 카드의 수치 ───────────── */

/** 카드 글의 수가 실제 수치와 같은지: 글에서 수를 모두 뽑아 견준다 */
test('카드의 글에 적힌 수는 실제 수치와 같다', () => {
  const pct = (x: number): number => Math.round(x * 100);
  const want: Record<AdrId, number[]> = {
    micro: [pct(N.micro.dmg - 1)],
    monorepo: [pct(N.monorepo.dmg - 1), N.monorepo.slots],
    legacy: [pct(N.legacy.dmg - 1)],
    pets: [pct(N.pets.dmg - 1), N.pets.amount],
    retry: [N.retry.pierce],
    event_queue: [1 / N.event_queue.chance],
    gc: [N.gc.gems],
    agile: [1, pct(N.agile.perSecond), pct(N.agile.max), N.agile.rest],
    tdd: [N.tdd.every, pct(N.tdd.step), pct(N.tdd.max)],
    serverless: [pct(N.serverless.cd - 1)],
    crunch: [pct(N.crunch.cd - 1)],
    yolo: [1, 3, 5, pct(N.yolo.bossHp - 1)],
  };
  for (const id of ADR_IDS) {
    const text = `${ADRS[id].good} | ${ADRS[id].cost}`;
    assert.deepEqual([...text.matchAll(/[-+]?\d+/g)].map((m) => Number(m[0])), want[id], `${id}: ${text}`);
  }
  assert.equal(N.pets.area, N.pets.dmg, "'피해와 크기 +20%' 한마디로 적었다");
  assert.equal(N.micro.amount, 1, "'하나씩'");
  assert.equal(N.crunch.hp, 0.5, "'절반'");
  // 320px 화면의 카드 한 장에 두 줄씩 들어가게 (한 줄 약 22자)
  for (const id of ADR_IDS) assert.ok(ADRS[id].good.length <= 40 && ADRS[id].cost.length <= 40, `${id} 가 너무 길다`);
});

const ALL: HasUpgrades = { up: Object.fromEntries(WEAPON_IDS.map((w) => [w, UPGRADES[w].max])) };
/** 결정을 켠 것과 끈 것의 능력치 비율(더해지는 것은 차이) */
function delta(id: WeaponId, adr: AdrId[], state: Partial<AdrState> = {}, hp?: number) {
  const a = effectiveStats(ALL, id);
  const b = effectiveStats({ ...ALL, adr, adrState: { ...newAdrState(), ...state }, hp }, id);
  const r = (x: number, y: number): number => (x === 0 ? 1 : Math.round((y / x) * 1e6) / 1e6);
  assert.deepEqual([b.speed, b.dur, b.chance], [a.speed, a.dur, a.chance], '속도·지속·확률을 바꾸는 카드는 없다');
  return { dmg: r(a.dmg, b.dmg), cd: r(a.cd, b.cd), area: r(a.area, b.area), amount: b.amount - a.amount, pierce: b.pierce - a.pierce };
}
const NONE = { dmg: 1, cd: 1, area: 1, amount: 0, pierce: 0 };

test('켬/끔: 무기마다 붙는 카드의 수치 (무기 44가지 모두)', () => {
  const evolved = new Set<string>(EVOLUTIONS.map((e) => e.id));
  const fixed = (w: WeaponId): boolean => (UPGRADES[w] as WeaponDef).ignores?.includes('amount') ?? false;
  for (const w of WEAPON_IDS) {
    const dmg = (x: number): number => (effectiveStats(ALL, w).dmg === 0 ? 1 : x);
    assert.deepEqual(delta(w, ['micro']), { ...NONE, dmg: dmg(0.85), amount: fixed(w) ? 0 : 1 }, w);
    assert.deepEqual(delta(w, ['monorepo']), { ...NONE, dmg: dmg(1.35) }, w);
    assert.deepEqual(delta(w, ['legacy']), evolved.has(w) ? NONE : { ...NONE, dmg: dmg(1.35) }, w);
    const pet = (ADR_PETS as readonly string[]).includes(w);
    assert.deepEqual(delta(w, ['pets']), pet ? { ...NONE, dmg: 1.2, area: 1.2, amount: w === 'code_review' ? 0 : 1 } : NONE, w);
    assert.deepEqual(delta(w, ['retry']), { ...NONE, pierce: (ADR_PIERCING as readonly string[]).includes(w) ? 2 : 0 }, w);
    for (const off of ['event_queue', 'gc', 'yolo'] as const) assert.deepEqual(delta(w, [off]), NONE, w);
    assert.equal(delta(w, ['micro', 'pets']).amount, fixed(w) ? 0 : pet ? 2 : 1, '함께 쌓인다');
  }
  // 재시도 정책의 목록: 꿰뚫는 수가 정해진 투사체 (0 도 있다). 끝없이 꿰뚫는 것과 관통이 뜻 없는 것은 없다
  for (const w of ADR_PIERCING) assert.ok(effectiveStats(ALL, w).pierce < 999 || w === 'taocp', w);
  // 캐릭터와 상관없이 같은 몫이 곱해진다
  for (const char of CHARACTER_IDS) {
    const base = effectiveStats({ up: { regex: 4 }, char }, 'regex');
    assert.ok(Math.abs(effectiveStats({ up: { regex: 4 }, char, adr: ['monorepo'] }, 'regex').dmg - base.dmg * 1.35) < 1e-9);
  }
});

test('켬/끔: 상태를 보는 카드. 상태를 모르면(메뉴) 붙지 않는다', () => {
  assert.deepEqual(delta('regex', ['serverless'], { still: 0.4 }), NONE, '0.4초까지는 아직');
  assert.deepEqual(delta('regex', ['serverless'], { still: 0.45 }), { ...NONE, cd: 0.72 });
  assert.deepEqual(delta('regex', ['crunch'], {}, 50), NONE, '딱 절반은 아직');
  assert.deepEqual(delta('regex', ['crunch'], {}, 49.9), { ...NONE, cd: 0.72 });
  assert.deepEqual(delta('regex', ['crunch', 'serverless'], { still: 9 }, 1), { ...NONE, cd: 0.5184 });
  const might = (adr: AdrId[], s: Partial<AdrState>): number => Math.round((mightOf({ up: {}, adr, adrState: { ...newAdrState(), ...s } }) - 1) * 1e6) / 1e6;
  assert.deepEqual([0, 1, 5, 7.5, 60].map((walk) => might(['agile'], { walk })), [0, 0.04, 0.2, 0.3, 0.3]);
  assert.deepEqual([9.9, 10, 25, 40, 900].map((noHit) => might(['tdd'], { noHit })), [0, 0.1, 0.2, 0.4, 0.4]);
  assert.equal(might(['agile', 'tdd'], { walk: 60, noHit: 60 }), 0.7, '패시브처럼 더해진다');
  for (const id of ['serverless', 'crunch', 'agile', 'tdd'] as const) {
    assert.deepEqual(effectiveStats({ ...ALL, adr: [id] }, 'regex'), effectiveStats(ALL, 'regex'), `${id}: 메뉴에서는 그대로`);
    assert.equal(adrMight({ up: {}, adr: [id] }), 0);
  }
});

test('맞는 빌드에서도 카드 하나의 몫은 피해 ×2.0 을 넘지 않는다 (피해 × 개수 ÷ 쿨다운)', () => {
  // 개수가 1 인 무기는 개수 +1 이 두 배라, 그런 무기만 따로 세지 않게 상한을 카드 전체의 평균으로 본다
  const state = { ...newAdrState(), still: 9, walk: 60, noHit: 60 };
  const power = (p: HasUpgrades, w: WeaponId): number => {
    const s = effectiveStats(p, w);
    return (s.dmg * Math.max(1, s.amount)) / s.cd;
  };
  const armed = WEAPON_IDS.filter((w) => effectiveStats(ALL, w).dmg > 0 && w !== 'two_factor' && w !== 'security_key');
  for (const id of ADR_IDS) {
    const list = id === 'pets' ? armed.filter((w) => (ADR_PETS as readonly string[]).includes(w)) : armed;
    const mean = list.reduce((sum, w) => sum + power({ ...ALL, adr: [id], adrState: state, hp: 1 }, w) / power(ALL, w), 0) / list.length;
    assert.ok(mean <= 2.0, `${id}: ×${mean.toFixed(2)}`);
  }
});

test('보안 키와 2단계 인증: 쿨다운을 줄이는 결정 둘을 모두 가져도 방패를 다 쓴 뒤 무적이 끊긴다', () => {
  for (const w of ['two_factor', 'security_key'] as const) {
    const s = effectiveStats({ up: { [w]: UPGRADES[w].max, mech_keyboard: 5, keep_alive: 5 }, char: 'startup', adr: ['serverless', 'crunch', 'micro'], adrState: { ...newAdrState(), still: 9 }, hp: 1 }, w);
    assert.ok(s.cd > s.dur + 0.1, `${w}: 쿨다운 ${s.cd.toFixed(2)}초 > 무적 ${s.dur}초`);
  }
});

/* ───────────── 판에서 ───────────── */

test('이벤트 큐: 열에 하나, 다음 틱에 반경 34 가 터진다. 한 틱에 8번까지, 폭발이 잡은 것은 그다음 틱에', () => {
  const { w, p } = quiet(20, 1, { rm_rf: 1 });
  take(w, p, 'event_queue');
  let hits = 0;
  let kills = 0;
  for (let round = 0; round < 40; round++) {
    p.cd.rm_rf = 0;
    const bugs = Array.from({ length: 12 }, (_, i) => enemy(9000 + round * 100 + i, p.x + 100 + i, p.y, 1));
    tick(w, bugs);
    kills += 12;
    hits += p.adrState.booms.length;
    w.gems = [];
    tick(w);
    w.gems = [];
    assert.equal(p.adrState.booms.length, 0);
  }
  assert.ok(hits / kills > 0.06 && hits / kills < 0.15, `터진 비율 ${(hits / kills).toFixed(3)}`);
  // 상한
  p.cd.rm_rf = 0;
  tick(w, Array.from({ length: 400 }, (_, i) => enemy(20_000 + i, p.x + 100 + (i % 20), p.y, 1)));
  assert.equal(p.adrState.booms.length, N.event_queue.max);
  // 피해 12 + 레벨, 반경 34 (버그의 몸이 걸치면 맞는다)
  p.level = 7;
  p.cd.rm_rf = 1e9;
  p.adrState.booms = [[p.x + 200, p.y]];
  const r = ENEMIES.merge_conflict.r;
  const near = enemy(30_000, p.x + 200, p.y + 33 + r);
  const far = enemy(30_001, p.x + 200, p.y - 36 - r);
  const chain = enemy(30_002, p.x + 200, p.y, 1);
  tick(w, [near, far, chain]);
  assert.deepEqual([1e9 - near.hp, 1e9 - far.hp], [19, 0]);
  assert.ok(chain.hp <= 0 && w.zones.some((z) => z.dmg === 0 && z.kind === 'blast'), '화면에도 보인다');
  assert.equal(p.log.dealt.event_queue! > 0, true, '회고에는 결정의 몫으로');
});

test('이벤트 큐: 고르는 동안(함께 하기) 앞서 쏜 것이 잡은 버그도 제자리에서 바로 터지고, 쓰러진 사람의 것은 터지지 않는다', () => {
  const { w, ps } = quiet(21, 2);
  const [a, b] = ps as [Player, Player];
  take(w, a, 'event_queue');
  const put = (): Enemy => {
    a.adrState.booms = [[a.x + 500, a.y]];
    const e = enemy(w.nextId++, a.x + 500, a.y);
    tick(w, [e]);
    return e;
  };
  a.offers = ['coffee'];
  assert.ok(put().hp < 1e9);
  a.offers = null;
  a.alive = false;
  assert.equal(put().hp, 1e9);
  assert.equal(a.adrState.booms.length, 0, '일어난 뒤에 엉뚱하게 터지지 않는다');
  assert.ok(b.alive);
});

test('가비지 컬렉션: 60개마다 반경 234 물결 하나. 한꺼번에 많이 주우면 0.5초 간격으로 차례로 나가고, 남은 수는 이어진다', () => {
  const { w, p } = quiet(22);
  take(w, p, 'gc');
  p.level = 10;
  const drop = (n: number): void => void (w.gems = Array.from({ length: n }, () => ({ id: w.nextId++, x: p.x, y: p.y, v: 1 })));
  const waves = (): number => w.zones.filter((z) => z.src === 'gc').length;
  drop(59);
  run(w, 0.2);
  assert.deepEqual([p.adrState.gems, waves()], [59, 0]);
  const near = enemy(1, p.x + 230, p.y);
  const far = enemy(2, p.x - 260, p.y);
  drop(1);
  run(w, 1.2, [near, far]);
  assert.deepEqual([1e9 - near.hp, 1e9 - far.hp, p.adrState.gems], [20 + 15, 0, 0], '피해 20 + 레벨 × 1.5, 한 번만');
  assert.equal(p.log.dealt.gc, 35, '회고에는 결정의 몫으로');
  assert.equal(p.log.dealt.flooding, undefined);
  // 자석: 200개 = 물결 셋, 20개는 남는다
  drop(200);
  const born = new Set<number>();
  const at: number[] = [];
  for (let i = 0; i < 60; i++) {
    tick(w);
    for (const z of w.zones) if (z.src === 'gc' && !born.has(z.id)) born.add(z.id), at.push(w.tick);
  }
  assert.equal(at.length, 3);
  assert.deepEqual([at[1]! - at[0]!, at[2]! - at[1]!], [10, 10]);
  assert.equal(p.adrState.gems, 20);
  // 영역이 가득 차 있으면 잃지 않고 자리가 날 때 낸다
  p.adrState.gems = 60;
  w.zones = Array.from({ length: MAX_ZONES }, () => ({ id: w.nextId++, kind: 'pool', w: 'hotfix', owner: 0, x: 1e5, y: 0, r: 5, aux: 0, ttl: 0.3, dmg: 1, every: 1, born: 0 }));
  tick(w);
  assert.deepEqual([p.adrState.gems, waves()], [60, 0]);
  run(w, 0.5);
  assert.deepEqual([p.adrState.gems, waves()], [0, 1]);
  // 결정이 없으면 세지 않는다
  const q = quiet(23);
  q.w.gems = [{ id: 1, x: q.p.x, y: q.p.y, v: 1 }];
  run(q.w, 0.2);
  assert.equal(q.p.adrState.gems, 0);
});

test('애자일: 걷는 동안만 쌓이고, 1초까지 멈추는 것은 봐주고, 더 멈추면 처음부터', () => {
  const { w, p } = quiet(24);
  setInput(w, p.id, 1, 0);
  run(w, 5);
  take(w, p, 'agile');
  assert.equal(adrMight(p), 0, '고르기 전에 걸은 것은 세지 않는다');
  run(w, 3);
  assert.ok(Math.abs(adrMight(p) - 0.12) < 1e-6);
  setInput(w, p.id, 0, 0);
  run(w, 1);
  assert.ok(Math.abs(adrMight(p) - 0.12) < 1e-6, '카드를 누르느라 손을 떼도');
  setInput(w, p.id, 0, 1);
  run(w, 1);
  assert.ok(Math.abs(adrMight(p) - 0.16) < 1e-6, '방향은 상관없다');
  setInput(w, p.id, 0.1, 0);
  run(w, 1.05);
  assert.equal(adrMight(p), 0, '거의 0 인 입력은 걷는 것이 아니다');
});

test('서버리스: 0.4초 넘게 서 있어야 붙는다. 틱이 끝나기 직전에만 손을 떼어 걸으면서 멈춘 척할 수 없다', () => {
  const { w, p } = quiet(25, 1, { regex: 1 });
  take(w, p, 'serverless');
  run(w, 0.4);
  assert.equal(effectiveStats(p, 'regex').cd, 1);
  tick(w);
  assert.equal(effectiveStats(p, 'regex').cd, 0.72);
  setInput(w, p.id, 1, 0);
  tick(w);
  assert.equal(effectiveStats(p, 'regex').cd, 1, '걸으면 바로 풀린다');
  const x = p.x;
  for (let i = 0; i < 40; i++) {
    setInput(w, p.id, 1, 0, 0);
    setInput(w, p.id, 0, 0, 0.95);
    tick(w);
  }
  assert.ok(p.x - x > 100, '걸었다');
  assert.equal(p.adrState.still, 0);
  // 실제로 더 자주 쏜다
  const shots = (still: boolean): number => {
    const q = quiet(26, 1, { regex: 1 });
    take(q.w, q.p, 'serverless');
    const seen = new Set<number>();
    for (let i = 0; i < 20 * 20; i++) {
      if (!still) setInput(q.w, q.p.id, i % 2 ? 1 : -1, 0);
      tick(q.w);
      for (const s of q.w.shots) seen.add(s.id);
    }
    return seen.size;
  };
  const [walk, stand] = [shots(false), shots(true)];
  assert.ok(stand / walk > 1.3 && stand / walk < 1.45, `${walk} → ${stand}`);
});

test('서버리스·크런치는 그 상태로 있은 시간만큼만 붙는다: 쏘기 직전에만 서도, 쏜 뒤에 내내 서 있어도', () => {
  // 8초마다 채우는 2단계 인증을 5분 동안 몇 번 채우는지. on: 남은 쿨다운을 보고 그 상태일지 정한다
  const count = (adr: AdrId, on: (cd: number) => boolean): number => {
    const { w, p } = quiet(27, 1, { two_factor: 1 });
    take(w, p, adr);
    let n = 0;
    for (let i = 0; i < 20 * 300; i++) {
      p.charges = 0;
      const cd = p.cd.two_factor ?? 0;
      const yes = on(cd);
      if (adr === 'serverless') setInput(w, p.id, yes ? 0 : 1, 0);
      else p.hp = yes ? 40 : 100;
      tick(w);
      if (cd < 0.1 && p.cd.two_factor! > 1) n++;
    }
    return n;
  };
  for (const adr of ['serverless', 'crunch'] as const) {
    const [never, always, before, after] = [count(adr, () => false), count(adr, () => true), count(adr, (cd) => cd <= 0.5), count(adr, (cd) => cd > 0.5)];
    assert.ok(always / never > 1.33 && always / never < 1.43, `${adr}: ${never} → ${always}`);
    assert.ok(before - never <= 2, `${adr}: 쏘기 직전에만은 ${before}`);
    assert.ok(always - after <= 3, `${adr}: 쏜 뒤에는 내내 ${after}`);
  }
  // 상태가 바뀐 틱에 남은 시간이 한 번만 바뀌고, 되돌아오면 처음과 같다
  const { w, p } = quiet(27, 1, { rm_rf: 1 });
  take(w, p, 'crunch');
  p.cd.rm_rf = 20;
  p.hp = 10;
  tick(w);
  assert.ok(Math.abs(p.cd.rm_rf - (20 * 0.72 - DT)) < 1e-9);
  tick(w);
  assert.ok(Math.abs(p.cd.rm_rf - (20 * 0.72 - 2 * DT)) < 1e-9);
  p.hp = 100;
  tick(w);
  assert.ok(Math.abs(p.cd.rm_rf - (20 - (2 * DT) / 0.72 - DT)) < 1e-9);
});

test('쿨다운을 줄이는 결정은 러버덕의 주기와 커밋 히스토리의 간격에도 붙는다 (둘은 쿨다운을 따로 센다)', () => {
  const duty = (adr: AdrId[]): number => {
    const { w, p } = quiet(27, 1, { rubber_duck: 1 });
    take(w, p, ...adr);
    let on = 0;
    for (let i = 0; i < 20 * 110; i++) {
      p.hp = 40;
      tick(w);
      if (p.duckOn > 0) on++;
    }
    return on / (20 * 110);
  };
  // 도는 시간 3초, 주기 5.5초 → 5.5 × 0.72 = 3.96초
  assert.ok(Math.abs(duty([]) - 3 / 5.5) < 0.02, `${duty([])}`);
  assert.ok(Math.abs(duty(['crunch']) - 3 / 3.96) < 0.02, `${duty(['crunch'])}`);
  const steps = (adr: AdrId[]): number => {
    const { w, p } = quiet(28, 1, { commit_history: 1 });
    take(w, p, ...adr);
    setInput(w, p.id, 1, 0);
    const seen = new Set<number>();
    for (let i = 0; i < 20 * 30; i++) {
      p.hp = 40;
      tick(w);
      for (const z of w.zones) seen.add(z.id);
    }
    return seen.size;
  };
  assert.ok(Math.abs(steps(['crunch']) / steps([]) - 1 / 0.72) < 0.03);
});

test('테스트 주도 개발: 맞으면 처음부터. 방패가 막은 것은 맞은 것이 아니다', () => {
  const { w, p } = quiet(29);
  take(w, p, 'yolo'); // 결정이 하나라도 있으면 시간은 흐른다
  run(w, 30);
  take(w, p, 'tdd');
  assert.equal(p.adrState.noHit, 0, '고른 때부터 센다');
  run(w, 10);
  assert.ok(Math.abs(adrMight(p) - 0.1) < 1e-9);
  p.charges = 1;
  p.up.two_factor = 1;
  p.cd.two_factor = 99;
  const bite = (): void => {
    p.iframe = 0;
    tick(w, [enemy(w.nextId++, p.x, p.y)]);
  };
  bite();
  assert.ok(adrMight(p) > 0 && p.charges === 0);
  delete p.up.two_factor;
  bite();
  assert.ok(p.hp < maxHpOf(p) && adrMight(p) === 0);
  assert.ok(p.adrState.noHit <= DT + 1e-9);
});

test('멈춘 시간은 세지 않는다: 선택창·상자 창에서 시간을 벌 수 없고, 함께 하기에서 고르는 동안에도 흐르지 않는다', () => {
  // 혼자: 월드가 멈춘다
  const { w, p } = quiet(30);
  take(w, p, 'tdd', 'serverless', 'agile');
  setInput(w, p.id, 1, 0);
  run(w, 2);
  const was = { ...p.adrState };
  p.offers = ['coffee'];
  run(w, 15);
  p.offers = null;
  p.opening = 6;
  run(w, 5);
  p.opening = 0;
  assert.deepEqual(p.adrState, was);
  // 함께: 월드는 돌지만 고르는 사람의 것은 흐르지 않는다 (맞지도 않으므로, 흐르면 창을 띄워 두는 것이 이득이 된다)
  const c = quiet(31, 2);
  const [a] = c.ps as [Player, Player];
  take(c.w, a, 'tdd', 'serverless', 'agile');
  run(c.w, 1);
  const before = { ...a.adrState };
  a.offers = ['coffee'];
  a.offerKind = 'up';
  const t0 = c.w.tick;
  run(c.w, 15);
  assert.ok(c.w.tick - t0 >= 299);
  assert.deepEqual(a.adrState, before);
});

test('쓰러졌다가 동료가 살리면 상태는 처음부터, 고른 결정은 그대로', () => {
  const { w, ps } = quiet(32, 2);
  const [a] = ps as [Player, Player];
  take(w, a, 'agile', 'tdd');
  setInput(w, a.id, 1, 0);
  run(w, 12);
  assert.ok(adrMight(a) > 0.35);
  a.hp = 1;
  a.iframe = 0;
  tick(w, [enemy(77, a.x, a.y)]);
  assert.equal(a.alive, false);
  standUp(w, a);
  assert.equal(adrMight(a), 0);
  assert.deepEqual([a.moveTime, a.adr], [0, ['agile', 'tdd']]);
});

test('YOLO 배포: 보스 체력 ×1.6 과 한 단계 좋은 상자는 같은 보스에 붙는다. 월요일 아침·전면 장애·티켓 상자에는 붙지 않는다', () => {
  const { w, p } = quiet(33);
  const hp = (type: EnemyId): number => {
    const e = spawnEnemy(w, type, p);
    w.enemies = [];
    return e.hp;
  };
  const kinds = ['god_class', 'boss_bug', 'monolith', 'monday', 'outage', 'bug'] as const;
  const before = kinds.map(hp);
  take(w, p, 'yolo');
  assert.deepEqual(kinds.map(hp).map((x, i) => Math.round((x / before[i]!) * 100) / 100), [1.6, 1.6, 1.6, 1, 1, 1]);
  /** by 를 따라 나온 보스를 잡고 opener 가 연다: 든 강화의 수 */
  const open = (world: World, by: Player, opener: Player, tier: 1 | 2 | 3): number => {
    opener.up = { console_log: 1, regex: 1, hotfix: 1 };
    const e = spawnEnemy(world, 'god_class', by);
    world.enemies = [];
    e.chest = [tier, 0, 0, 0];
    world.items = [];
    dropChest(world, e);
    Object.assign(world.items[0]!, { x: opener.x, y: opener.y });
    world.events = [];
    tick(world);
    const ev = world.events.find((x) => x.type === 'chest');
    return ev?.type === 'chest' ? ev.items.length : -1;
  };
  assert.deepEqual([open(w, p, p, 1), open(w, p, p, 2), open(w, p, p, 3)], [3, 5, 5]);
  // 티켓의 상자, 고르기 전에 떨어져 있던 상자
  assert.equal(chest(w, p, 1).length, 1);
  // 함께 하기: 한 사람만 골랐으면 그 사람을 따라 나온 보스만 세고, 그 상자는 누가 열어도 좋다. 다른 보스의 상자는 그 사람이 열어도 그대로다
  const c = quiet(33, 2);
  const [a, b] = c.ps as [Player, Player];
  b.x = a.x + 500;
  take(c.w, a, 'yolo');
  assert.deepEqual([open(c.w, a, a, 1), open(c.w, a, b, 1), open(c.w, b, a, 1), open(c.w, b, b, 1)], [3, 3, 1, 1]);
});

test('러버덕은 결정으로 개수가 늘어도 6마리까지다: 화면이 7마리를 코드 리뷰로 그린다', () => {
  const { w, p } = quiet(34, 1, { rubber_duck: 8, git_fork: 2 });
  p.adr = ['micro', 'pets'];
  assert.equal(effectiveStats(p, 'rubber_duck').amount, 8);
  tick(w);
  const ducks = buildSnapshot(w, p.id)!.p[0]![6];
  assert.equal(ducks, 6);
});

test('저장된 결정 거르기: 아는 것만, 겹치지 않게, 네 개까지. 배열이 아니면 null', () => {
  assert.deepEqual(pickedAdrs(['gc', 'gc', 'nope', 3, 'yolo', null]), ['gc', 'yolo']);
  assert.deepEqual(pickedAdrs([...ADR_IDS]), ADR_IDS.slice(0, 4));
  assert.deepEqual(pickedAdrs([]), []);
  for (const bad of [null, undefined, 'gc', { 0: 'gc' }, 3]) assert.equal(pickedAdrs(bad), null);
});

/* ───────────── 상자와 첫 선물 ───────────── */

/** 상자 하나를 열고 나온 것 */
function chest(w: World, p: Player, tier: 1 | 2 | 3): UpgradeId[] {
  w.items = [{ id: w.nextId++, kind: 'chest', x: p.x, y: p.y, ttl: 9, chest: [tier, 0, 0, 0] }];
  w.events = [];
  tick(w);
  const ev = w.events.find((e) => e.type === 'chest');
  return ev?.type === 'chest' ? ev.items : [];
}

test('상자: 진화할 것이 없으면 짝을 갖춘 재료 무기부터 올리고, 다 차면 그 자리에서 진화한다', () => {
  for (let s = 0; s < 60; s++) {
    // 정규표현식만 짝(CDN)이 있다. 카나리아는 부엉이가 없고, 핫픽스는 짝이 없다
    const { w, p } = quiet(5000 + s, 1, { regex: 6, cdn: 2, canary: 3, hotfix: 2, stack_overflow: 1 });
    assert.deepEqual(chest(w, p, 3).slice(0, 3), ['regex', 'regex', 'grep_r'], '6 → 7 → 8단계 → 진화');
    assert.equal(p.up.grep_r, 1);
  }
  // 재료가 여럿이면 그 가운데 무작위, 합치기는 두 무기를 모두 가지고 있을 때
  const seen = new Set<UpgradeId>();
  for (let s = 0; s < 60; s++) {
    const { w, p } = quiet(6000 + s, 1, { regex: 1, cdn: 1, canary: 3, night_owl: 8, coffee: 1 });
    for (const u of chest(w, p, 1)) seen.add(u);
  }
  assert.deepEqual([...seen].sort(), ['canary', 'regex']);
  // 짝을 갖춘 재료가 없으면 예전처럼 가진 것 모두에서
  const any = new Set<UpgradeId>();
  for (let s = 0; s < 80; s++) {
    const { w, p } = quiet(7000 + s, 1, { regex: 1, coffee: 1, hotfix: 1 });
    for (const u of chest(w, p, 1)) any.add(u);
  }
  assert.deepEqual([...any].sort(), ['coffee', 'hotfix', 'regex']);
});

test('상자: 비밀 난수를 쓰는 횟수는 예전과 같다 (굴림 셋 + 올린 것마다 하나, 진화는 0)', () => {
  let calls = 0;
  const rnd = sfc32(9);
  const w = createWorld({ rng: sfc32(8), secret: () => (calls++, rnd()) });
  const p = addPlayer(w, 'a');
  p.xpNext = 1e12;
  p.joined = Infinity;
  w.itemCd = w.magnetCd = 1e9;
  p.up = { regex: 7, cdn: 1, coffee: 1 };
  calls = 0;
  const items = chest(w, p, 3);
  assert.deepEqual(items.slice(0, 2), ['regex', 'grep_r']);
  assert.equal(calls, 3 + 4, '다섯 중 하나는 진화');
});

test('상자 창: 혼자 하는 판만 6초 멈춘다. 저절로 이어지고, 함께 하기는 멈추지 않는다', () => {
  const { w, p } = quiet(40, 1, { regex: 1 });
  w.solo = true;
  chest(w, p, 1);
  assert.equal(p.opening, 6);
  const at = w.tick;
  run(w, 5.9);
  assert.equal(w.tick, at);
  assert.equal(w.paused, true);
  run(w, 0.15);
  assert.ok(w.tick > at && p.iframe > 0);
  assert.equal(Number(p.opening), 0);
  assert.equal(p.chestNo, 1);
  const coop = quiet(42, 2, { regex: 1 });
  chest(coop.w, coop.p, 1);
  assert.deepEqual([coop.p.opening, coop.w.paused], [0, false]);
});

test('상자: 올릴 것이 없는 칸은 저마다 야근 수당이다. 강화가 하나도 없으면 창을 열지 않고(멈추지 않고) 알리기만 한다', () => {
  const { w, p } = quiet(41, 1, { grep_r: 1 });
  w.solo = true;
  p.hp = 10;
  const max = maxHpOf(p);
  assert.deepEqual(chest(w, p, 3), []);
  assert.deepEqual([p.opening, p.chestNo, p.hp, p.overtimePay], [0, 0, max, 5]);
  assert.deepEqual(w.events, [{ type: 'refill', pid: p.id, hp: max - 10, chest: 5, overtimePay: 5 }]);
  const at = w.tick;
  tick(w);
  assert.equal(w.tick, at + 1, '월드가 멈추지 않는다');
  // 상한까지만
  p.overtimePay = OVERTIME_PAY_MAX - 2;
  chest(w, p, 3);
  assert.deepEqual([p.overtimePay, w.events], [OVERTIME_PAY_MAX, [{ type: 'refill', pid: p.id, hp: 0, chest: 2, overtimePay: OVERTIME_PAY_MAX }]]);
  // 다 받은 뒤에도 연 것은 알린다 (레벨업은 조용하다)
  chest(w, p, 1);
  assert.deepEqual([p.overtimePay, w.events], [OVERTIME_PAY_MAX, [{ type: 'refill', pid: p.id, hp: 0, chest: 0 }]]);
  // 몇 칸은 강화이고 몇 칸이 비었으면: 창에 함께 보인다
  const some = quiet(42, 1, { regex: 7, coffee: 4 });
  some.w.solo = true;
  assert.deepEqual(chest(some.w, some.p, 3).sort(), ['coffee', 'regex']);
  const ev = some.w.events.find((e) => e.type === 'chest');
  assert.ok(ev?.type === 'chest' && ev.pay === 3 && ev.no === 1);
  assert.deepEqual([some.p.opening, some.p.overtimePay], [6, 3]);
});

test('상자와 결정이 같은 틱: 상자 창이 먼저고, 닫힌 뒤에 결정을 묻는다', () => {
  const { w, p } = quiet(43, 1, { regex: 1 });
  w.solo = true;
  jump(w, 120 - DT);
  assert.equal(chest(w, p, 1).length, 1);
  assert.deepEqual([p.opening, p.offers, p.adrDue], [6, null, [1]]);
  run(w, 6.2);
  assert.deepEqual([p.opening, p.offerKind, p.adrNo], [0, 'adr', 1]);
});

test('첫 선물: 첫 틱에 한 번, 사람마다 여섯 개가 저마다 다른 쪽에. 주우면 첫 레벨업이다', () => {
  const w = createWorld(44);
  const p = addPlayer(w, 'a');
  tick(w);
  assert.equal(w.gems.length, 6);
  assert.ok(w.gems.every((g) => g.v === 1 && Math.abs(Math.abs(g.y - p.y) - 10) < 1e-9));
  const xs = w.gems.map((g) => Math.round(g.x - p.x));
  assert.deepEqual([Math.min(...xs), Math.max(...xs)], [56, 126]);
  tick(w);
  assert.equal(w.gems.length, 6, '한 번만');
  p.cd.console_log = 1e9;
  setInput(w, p.id, 1, 0);
  for (let i = 0; i < 60 && !p.offers; i++) tick(w);
  assert.ok(p.offers && p.level === 2, `${w.time.toFixed(1)}초에 첫 레벨업`);
  const c = createWorld(45);
  const four = Array.from({ length: 4 }, (_, i) => addPlayer(c, `p${i}`));
  tick(c);
  assert.equal(c.gems.length, 24);
  for (const [i, q] of four.entries()) {
    const mine = c.gems.slice(i * 6, i * 6 + 6);
    for (const g of mine) assert.ok(four.every((o) => o === q || Math.hypot(g.x - q.x, g.y - q.y) < Math.hypot(g.x - o.x, g.y - o.y) + 60));
  }
  const dirs = four.map((q, i) => Math.round(Math.atan2(c.gems[i * 6 + 5]!.y - q.y, c.gems[i * 6 + 5]!.x - q.x)));
  assert.equal(new Set(dirs).size, 4, '저마다 다른 쪽');
});

/* ───────────── 약한 무기 다섯 ───────────── */

test('약한 무기 다섯의 수치 (설계의 값)', () => {
  const of = (w: WeaponId): number[] => {
    const { dmg, cd, amount, area, dur, pierce } = weaponStats(w, 1);
    return [dmg, cd, amount, area, dur, pierce];
  };
  assert.deepEqual(of('grep_r'), [32, 0.4, 5, 6, 0.65, 5]);
  assert.deepEqual(of('agi'), [150, 1.6, 4, 10, 2, 6]);
  assert.deepEqual(of('absolute_zero'), [30, 0.5, 1, 150, 3, 999]);
  assert.deepEqual(of('fork_bomb'), [45, 1, 6, 26, 0.6, 3]);
  assert.equal(of('rm_rf')[1], 32);
});

test('언 버그는 얼리는 무기를 가진 사람의 다른 무기에 더 다친다: 코드 프리즈 1.3배, 절대 영도 1.6배. 얼리는 무기 셋은 붙지 않는다', () => {
  const hurt = (up: Partial<Record<UpgradeId, number>>, w: WeaponId, frozen: number): number => {
    const { w: world, p } = quiet(50, 1, up);
    for (const u of Object.keys(up) as UpgradeId[]) if (u !== w) p.cd[u] = 1e9;
    const e = enemy(1, p.x + 40, p.y);
    e.resFreeze = 9; // 때린 무기가 얼리지 못하게 (처음부터 얼어 있는 것만 본다)
    e.frozen = frozen;
    for (let i = 0; i < 12 && e.hp === 1e9; i++) tick(world, [e]);
    return Math.round((1e9 - e.hp) * 100) / 100;
  };
  const base = hurt({ hot_reload: 1 }, 'hot_reload', 0);
  assert.ok(base > 0);
  assert.equal(hurt({ hot_reload: 1 }, 'hot_reload', 9), base, '얼리는 무기가 없으면 그대로');
  assert.equal(hurt({ hot_reload: 1, code_freeze: 1 }, 'hot_reload', 0), base, '얼지 않았으면 그대로');
  assert.ok(Math.abs(hurt({ hot_reload: 1, code_freeze: 1 }, 'hot_reload', 9) - base * 1.3) < 0.01);
  assert.ok(Math.abs(hurt({ hot_reload: 1, absolute_zero: 1 }, 'hot_reload', 9) - base * 1.6) < 0.01);
  const dbg = hurt({ debugger: 1 }, 'debugger', 0);
  assert.equal(hurt({ debugger: 1, absolute_zero: 1 }, 'debugger', 9), dbg, '디버거는 스스로 멈추므로 붙지 않는다');
});

test('포크 폭탄: 버그를 잡은 스레드가 좌우 40도로 갈라진다. 두 세대까지, 하나가 한 번만, 투사체 상한 안에서', () => {
  const { w, p } = quiet(51, 1, { fork_bomb: 1 });
  p.cd.fork_bomb = 1e9;
  const shoot = (gen?: number): void => {
    w.shots = [{ id: w.nextId++, kind: 'bomb', w: 'fork_bomb', owner: p.id, x: p.x, y: p.y, vx: 380, vy: 0, ttl: 0.6, life: 0.6, age: 0, dmg: 45, pierce: 3, r: 6.5, rehit: 0, hit: new Set(), turn: 0, ...(gen ? { gen } : {}) }];
  };
  const kids = (): number[] => w.shots.filter((s) => Math.abs(s.vy) > 1).map((s) => Math.round((Math.atan2(s.vy, s.vx) * 180) / Math.PI)).sort((a, b) => a - b);
  shoot();
  const two = [enemy(1, p.x + 24, p.y, 10), enemy(2, p.x + 26, p.y, 10)];
  tick(w, two);
  assert.ok(two.every((e) => e.hp <= 0));
  assert.deepEqual(kids(), [-40, 40], '둘을 잡아도 한 번만 갈라진다');
  assert.ok(w.shots.filter((s) => s.gen === 1).every((s) => s.dmg === 45 && s.pierce <= 3));
  shoot(2);
  tick(w, [enemy(3, p.x + 30, p.y, 10)]);
  assert.deepEqual(kids(), [], '두 번째 세대는 더 갈라지지 않는다');
  shoot();
  tick(w, [enemy(4, p.x + 30, p.y)]);
  assert.deepEqual(kids(), [], '잡지 못하면 갈라지지 않는다');
  // 버그로 가득해도 상한을 넘지 않는다
  p.cd.fork_bomb = 0;
  p.up.git_fork = 2;
  p.adr = ['micro'];
  let most = 0;
  for (let i = 0; i < 200; i++) {
    p.cd.fork_bomb = Math.min(p.cd.fork_bomb ?? 0, 0.1);
    tick(w, Array.from({ length: 200 }, (_, k) => enemy(1000 + i * 200 + k, p.x + Math.cos(k) * (30 + k), p.y + Math.sin(k) * (30 + k), 5)));
    w.gems = [];
    most = Math.max(most, w.shots.length);
  }
  assert.ok(most <= 320 && most > 60, `투사체 ${most}`);
});
