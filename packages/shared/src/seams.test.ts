/** 1.2.0 의 새 목록과 여러 파일이 함께 쓰는 작은 약속: 통신 번호의 차례, 예고 공격의 모양, 가장 센 한 대, 살리기 게이지, 새 메시지 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Grid } from './combat';
import {
  ADRS,
  ADR_IDS,
  ADR_KEY,
  ADR_TIMES,
  CHARACTERS,
  DEALT_IDS,
  ENEMIES,
  ENEMY_IDS,
  FIELD_ITEMS,
  FIELD_ITEM_KINDS,
  HAZARD_KINDS,
  POOL_EVERY,
  UPGRADE_IDS,
  WEAPON_IDS,
  WAVE_GAP,
  DT,
  PICK_INVULN_SECONDS,
  SnapshotDecoder,
  SnapshotEncoder,
  VIEW_RADIUS,
  addHazard,
  addPlayer,
  buildSnapshot,
  closeChest,
  createWorld,
  dropHazards,
  hazardAngle,
  hazardByte,
  hazardHits,
  hazardOf,
  isAdr,
  moveSpeedOf,
  offerKey,
  openAdr,
  parseClientMsg,
  pickInvuln,
  pickOffer,
  pullGems,
  raiseGauge,
  spawnEnemy,
  step,
  strike,
  warnFor,
  type Blow,
  type CharacterId,
  type Enemy,
  type EnemyId,
  type HazardShape,
  type Player,
} from './index';

test('목록: 통신 번호는 뒤에만 붙는다 (예전 번호가 그대로다)', () => {
  assert.deepEqual([ENEMY_IDS.indexOf('monday'), ENEMY_IDS.indexOf('y2k')], [16, 25]);
  assert.deepEqual(ENEMY_IDS.slice(26), ['stack_trace', 'oom', 'outage']);
  assert.deepEqual([...FIELD_ITEM_KINDS], ['heal', 'levelup', 'revive', 'chest', 'magnet', 'cause']);
  assert.equal(FIELD_ITEMS.cause.weight, 0, '저절로 놓이지 않는다');
  assert.deepEqual(HAZARD_KINDS.slice(0, 6), ['blast', 'lane', 'wave', 'ball', 'sweep', 'pool']);
  assert.ok(HAZARD_KINDS.length <= 16 && ADR_IDS.length <= 16, '4비트');
  assert.deepEqual([...DEALT_IDS], [...WEAPON_IDS, 'event_queue', 'gc']);
  assert.ok(ENEMIES.outage.boss && ENEMIES.outage.killRes && ENEMIES.outage.debuffRes);
});

test('결정: 열두 장, 강화와 이름이 겹치지 않고, 좋은 점과 대가가 한 줄씩 있다', () => {
  assert.equal(ADR_IDS.length, 12);
  assert.equal(new Set<string>([...ADR_IDS, ...UPGRADE_IDS]).size, ADR_IDS.length + UPGRADE_IDS.length);
  for (const id of ADR_IDS) {
    const d = ADRS[id];
    assert.ok(d.name && d.icon && d.good && d.cost, id);
    for (const u of d.fits) assert.ok(UPGRADE_IDS.includes(u), `${id}: ${u}`);
  }
  // 세 장 가운데 하나는 꼭 '아무 빌드나' 인 카드라, 한 판에 네 번 물어도 모자라지 않아야 한다
  assert.ok(ADR_IDS.filter((id) => ADRS[id].fits.length === 0).length >= ADR_TIMES.length);
  assert.ok(isAdr('yolo') && !isAdr('coffee') && !isAdr('__proto__') && !isAdr(3));
});

test('결정 창: 레벨업과 같은 길로 고르고, 그동안 강화 선택지는 비어 있다', () => {
  const w = createWorld(1);
  const p = addPlayer(w, 'a');
  assert.equal(offerKey(p), 1);
  openAdr(w, p, 3, ['gc', 'tdd', 'micro']);
  assert.deepEqual([p.offers, p.offerKind, offerKey(p)], [[], 'adr', ADR_KEY + 3]);
  assert.equal(pickOffer(w, p.id, 3), false, '범위 밖');
  assert.deepEqual([p.offers, p.adr], [[], []]);
  assert.equal(pickOffer(w, p.id, 1), true);
  assert.deepEqual([p.offers, p.adrOffers, p.adr, p.up], [null, [], ['tdd'], { console_log: 1 }]);
  assert.deepEqual(w.events, [{ type: 'offers', pid: p.id }]);
});

test('opened: 싣는 값이 없는 메시지. 더 실어 보낸 것은 버린다', () => {
  assert.deepEqual(parseClientMsg('{"t":"opened","no":3,"items":["debugger"],"pid":3}'), { t: 'opened', no: 3 });
  for (const no of ['', ',"no":-1', ',"no":1.5', ',"no":"1"', ',"no":1e9']) assert.equal(parseClientMsg(`{"t":"opened"${no}}`), null, no);
});

const shape = (h: Partial<HazardShape> & Pick<HazardShape, 'kind'>): HazardShape => ({ x: 0, y: 0, r: 10, a: 0, len: 0, ex: 0, born: 100, warn: 20, live: 1, ...h });
/** 때리기 시작한 지 k 틱째에 (x, y) 가 맞는지 */
const at = (h: HazardShape, k: number, x: number, y: number): boolean => hazardHits(h, h.born + h.warn + k, x, y);

test('예고 공격의 모양: 예고하는 동안에는 맞지 않고, 종류마다 정해진 때 정해진 자리만 때린다', () => {
  for (const kind of HAZARD_KINDS) {
    const h = shape({ kind, len: 100, live: 10, ex: kind === 'wave' ? 2 : kind === 'sweep' ? 64 : 0 });
    for (let k = -20; k < 0; k++) assert.equal(at(h, k, 5, 0), false, `${kind} 예고 중`);
    for (const k of [10, 11, 500]) assert.equal(at(h, k, 5, 0), false, `${kind} 끝난 뒤`);
  }
  const blast = shape({ kind: 'blast', r: 30, live: 5 });
  assert.deepEqual([at(blast, 0, 29, 0), at(blast, 0, 31, 0), at(blast, 1, 0, 0)], [true, false, false], '한 번만');
  const pool = shape({ kind: 'pool', r: 30, live: 60 });
  assert.deepEqual([0, 1, POOL_EVERY, POOL_EVERY + 1].map((k) => at(pool, k, 0, 10)), [true, false, true, false]);
  // 오른쪽으로 100px 를 10틱에: 앞에서부터 훑고 지나간다
  const lane = shape({ kind: 'lane', len: 100, live: 10 });
  assert.deepEqual([at(lane, 0, 80, 0), at(lane, 8, 80, 0), at(lane, 8, 80, 11), at(lane, 8, 20, 0)], [false, true, false, false]);
  const ball = shape({ kind: 'ball', r: 4, len: 100, live: 10, a: 64 }); // 아래로
  assert.deepEqual([at(ball, 5, 0, 55), at(ball, 5, 0, 75), at(ball, 5, 55, 0)], [true, false, false]);
  // 고리: 가운데는 지나간 뒤 안전하고, 빈틈(위의 a = 0, 두 개)에 서 있으면 맞지 않는다
  const wave = shape({ kind: 'wave', r: 6, len: 200, live: 10, ex: 2 });
  assert.deepEqual([at(wave, 4, 0, 90), at(wave, 4, 90, 0), at(wave, 4, -90, 0), at(wave, 4, 0, 10)], [true, false, false, false]);
  const edge = [WAVE_GAP - 0.02, WAVE_GAP + 0.02].map((a) => at(wave, 4, Math.cos(a) * 90, Math.sin(a) * 90));
  assert.deepEqual(edge, [false, true]);
  // 광선: 0 에서 시작해 시계 방향(아래)으로 반의 반 바퀴
  const sweep = shape({ kind: 'sweep', r: 6, len: 100, live: 10, ex: 64 });
  assert.deepEqual([at(sweep, 0, 60, 5), at(sweep, 9, 60, 0), at(sweep, 9, 0, 60), at(sweep, 9, 0, 120)], [true, false, true, false]);
  for (const rad of [0, 1, 3, 6.2, -2]) assert.ok(Math.abs(Math.sin(hazardAngle(hazardByte(rad)) - rad)) < 0.02);
  assert.equal(hazardOf([7, 99, 0, 0, 0, 0, 0, 0, 0, 0, -1, 0], 3), null);
});

test('예고 시간: 원 한가운데에서 0.4초 늦게 알아채도 가장 느린 캐릭터가 걸어 나온다', () => {
  const slowest = Math.min(...(Object.keys(CHARACTERS) as CharacterId[]).map((char) => moveSpeedOf({ up: {}, char })));
  for (const r of [24, 32, 34, 44, 66]) {
    const h = shape({ kind: 'blast', r, warn: warnFor(r) });
    assert.equal(at(h, 0, slowest * (warnFor(r) / 20 - 0.4), 0), false, `반경 ${r}`);
  }
});

test('예고 공격은 놓을 때 정수로 맞춘다: 화면이 받은 것과 서버가 때리는 것이 같은 모양이다', () => {
  const w = createWorld(4);
  const p = addPlayer(w, 'a');
  const e = spawnEnemy(w, 'god_class', p, p.x + 40, p.y);
  const h = addHazard(w, { kind: 'lane', x: p.x + 0.3, y: p.y, r: 9.4, a: 260.4, len: 129.6, ex: -3.2, warn: 9.2, delay: 0.45 * 20 + 0.4, live: 0.2, power: 14.5, by: e.id, from: e.type })!;
  assert.deepEqual([h.r, h.a, h.len, h.ex, h.warn, h.live, h.power], [9, 4, 130, -3, 19, 1, 14.5]);
  const s = buildSnapshot(w, p.id)!;
  const got = hazardOf(new SnapshotDecoder().decode(new SnapshotEncoder().encode(s)).d[0]!, s.tick)!;
  assert.deepEqual([got.kind, got.r, got.a, got.len, got.ex, got.warn, got.live, got.born, got.by], [h.kind, h.r, h.a, h.len, h.ex, h.warn, h.live, h.born, e.id]);
});

test('예고 공격을 일찍 치우면 화면에도 알린다 (한 번만 보내므로, 알리지 않으면 붉은 자리가 남는다)', () => {
  const w = createWorld(5);
  const p = addPlayer(w, 'a');
  const put = (kind: 'ball' | 'blast'): number => addHazard(w, { kind, x: p.x, y: p.y, r: 5, warn: 20, live: 5, power: 1 })!.id;
  const [a, ball, b] = [put('blast'), put('ball'), put('blast')];
  dropHazards(w, (h) => h.kind !== 'ball');
  assert.deepEqual(w.hazards.map((h) => h.id), [ball]);
  assert.deepEqual(buildSnapshot(w, p.id, w.tick - 1)!.zr, [a, b]);
});

test('예고 공격은 스냅샷에 실을 수 있는 거리 안에서만 보낸다 (길고 큰 것도 자리가 잘려 엉뚱한 곳에 그려지지 않게)', () => {
  const w = createWorld(6);
  const p = addPlayer(w, 'a');
  for (const x of [990, 1010, 5000]) addHazard(w, { kind: 'ball', x: p.x + x, y: p.y, r: 5, len: 900, warn: 20, live: 200, power: 1 });
  const s = buildSnapshot(w, p.id)!;
  assert.equal(s.d.length, 1);
  const back = new SnapshotDecoder().decode(new SnapshotEncoder().encode(s));
  assert.ok(Math.abs(back.d[0]![2] - (p.x + 990)) <= 1 / 8);
});

test('전면 장애는 멀리 있어도 모두에게 간다: 체력 막대가 깜빡이지 않고, 사라지면 쓰러진 것이다', () => {
  const w = createWorld(7);
  const p = addPlayer(w, 'a');
  const boss = spawnEnemy(w, 'outage', p, p.x + 900, p.y);
  const other = spawnEnemy(w, 'monolith', p, p.x + VIEW_RADIUS + 20, p.y);
  const enc = new SnapshotEncoder();
  const dec = new SnapshotDecoder();
  // 새로 실리는 자리는 ±512px 까지다 (codec.ts 의 NEAR_BITS): 그보다 멀어도 첫 장부터 정확하다
  for (let i = 0; i < 3; i++) {
    const s = buildSnapshot(w, p.id)!;
    const back = dec.decode(enc.encode(s));
    assert.deepEqual([back.e.map((e) => e[0]), back.b.map((b) => b[0])], [[boss.id], [boss.id]]);
    assert.ok(Math.abs(back.e[0]![2] - boss.x) <= 1 / 8 && Math.abs(back.e[0]![3] - boss.y) <= 1 / 8, String(back.e[0]));
    w.tick++;
    boss.x += 2;
  }
  other.x = p.x + VIEW_RADIUS - 20;
  assert.equal(buildSnapshot(w, p.id)!.b.length, 2);
});

test('경험치를 모두 끌어당기기: 자석과 같은 규칙이고 알림은 없다', () => {
  const w = createWorld(8);
  const p = addPlayer(w, 'a');
  for (const x of [50, 4000]) w.gems.push({ id: w.nextId++, x, y: 0, v: 1 });
  assert.equal(pullGems(w, p), 2);
  assert.equal(pullGems(w, p), 0, '이미 끌려오는 것은 다시 세지 않는다');
  assert.ok(w.gems.every((g) => g.to === p.id && g.hold));
  assert.deepEqual(w.events, []);
});

test('보물상자: 저마다 오른 뒤의 단계를 함께 알린다. 창을 닫으면 선택지를 고른 뒤처럼 잠깐 무적이다', () => {
  const w = createWorld(9);
  const p = addPlayer(w, 'a');
  p.up = { console_log: 8, test_coverage: 1, coffee: 3 };
  p.xpNext = 1e9;
  w.items.push({ id: w.nextId++, kind: 'chest', x: p.x, y: p.y, ttl: 60, chest: [3, 0, 0, 0] });
  step(w, DT);
  const ev = w.events.find((x) => x.type === 'chest')!;
  assert.equal(ev.items.length, 5);
  assert.deepEqual([ev.items[0], ev.levels[0]], ['debugger', 1], '진화가 먼저');
  const seen: Record<string, number> = { console_log: 8, test_coverage: 1, coffee: 3 };
  ev.items.forEach((id, i) => {
    assert.equal(ev.levels[i], (seen[id] ?? 0) + 1, `${id} ${i}`);
    seen[id] = ev.levels[i]!;
  });
  p.iframe = 0;
  assert.equal(closeChest(w, p.id), false, '열린 창이 없다');
  assert.equal(p.iframe, 0);
  p.opening = 3;
  assert.equal(closeChest(w, p.id), true);
  assert.equal(p.iframe, pickInvuln());
  assert.ok(PICK_INVULN_SECONDS >= pickInvuln());
});

test('한 틱에 맞는 것은 가장 센 한 대뿐이다. 힘이 0 인 것(OOM 에 닿음)은 맞은 것이 아니다', () => {
  const p = addPlayer(createWorld(2), 'a');
  const m = new Map<Player, Blow>();
  strike(m, p, 0, 'oom', 'touch');
  assert.equal(m.size, 0);
  strike(m, p, 5, 'bug', 'touch');
  strike(m, p, 18, null, 'blast');
  strike(m, p, 18, 'god_class', 'ball');
  strike(m, p, 10, 'typo', 'touch');
  assert.deepEqual([...m.values()], [{ power: 18, enemy: null, how: 'blast' }]);
});

test('살리기 게이지: 쓰러진 사람만, 조금이라도 찼으면 1, 가득이면 7', () => {
  const w = createWorld(3);
  const p = addPlayer(w, 'a');
  p.lift = 1.3;
  assert.equal(raiseGauge(w, p), 0, '살아 있다');
  p.alive = false;
  assert.equal(raiseGauge(w, p), 5);
  p.lift = 0.01;
  assert.equal(raiseGauge(w, p), 1);
  p.lift = 9;
  assert.equal(raiseGauge(w, p), 7);
  w.raised = 3;
  p.lift = 1.3;
  assert.equal(raiseGauge(w, p), 3, '팀이 살린 만큼 오래 걸린다');
  const watcher = addPlayer(w, 'b', true);
  watcher.lift = 3;
  assert.equal(raiseGauge(w, watcher), 0, '관전만 하는 사람은 몸이 없다');
});

test('격자: 몸이 큰 전면 장애는 들어 있을 때만 넓게 찾는다 (늘 넓히면 적끼리 밀어내는 짝이 달라져 예전 판과 어긋난다)', () => {
  const at = (type: EnemyId, x: number): Enemy => ({ type, x, y: 24, hp: 1 }) as Enemy;
  // 칸의 폭은 48: x = -1.9 는 옆 칸이다. 전면 장애의 반지름은 18 이라 x = 16 에 몸이 닿는다
  assert.equal(new Grid([at('outage', -1.9)]).nearest(16, 24, 0)?.type, 'outage');
  const seen: string[] = [];
  new Grid([at('bug', -1.9)]).candidates(16, 24, 0, (e) => void seen.push(e.type));
  assert.deepEqual(seen, [], '없을 때는 옆 칸까지 보지 않는다');
});
