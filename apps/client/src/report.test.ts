import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ADR_IDS, DEALT_IDS, ENEMIES, ENEMY_IDS, HAZARD_KINDS, WEAPON_IDS, type DealtId, type EnemyId, type HazardKind, type Postmortem, type WeaponId } from '@friday-deploy/shared';
import { DODGE, ENEMY_WHY, causeOf, dealtRows, fellAt, paceBars, parseReport, percent, shortNumber, verdictOf } from './report';

const d = (id: DealtId): number => DEALT_IDS.indexOf(id);
const w = (id: WeaponId): number => WEAPON_IDS.indexOf(id);
const by = (id: EnemyId, how: 'touch' | HazardKind): [number, number] => [ENEMY_IDS.indexOf(id), how === 'touch' ? 0 : HAZARD_KINDS.indexOf(how) + 1];
const GOOD: Postmortem = {
  dealt: [[d('console_log'), 900], [d('debugger'), 4000], [d('event_queue'), 100]], killer: by('god_class', 'lane'), taken: 300, lastTen: 160,
  pace: [10, 20, 5], evo: [[w('debugger'), 90]], adr: [[ADR_IDS.indexOf('micro'), 121]], outage: [1680, 1747], tickets: 2,
};

test('회고: 모양이 맞으면 그대로 받고, 준 피해는 많은 것부터 놓는다', () => {
  const r = parseReport(JSON.parse(JSON.stringify(GOOD)))!;
  assert.deepEqual(r, { ...GOOD, dealt: [[d('debugger'), 4000], [d('console_log'), 900], [d('event_queue'), 100]] });
});

test('회고: 어긋난 칸만 빼고 나머지는 남긴다. 무엇이 와도 던지지 않는다', () => {
  for (const bad of [null, undefined, 3, 'x', [], [1], true, {}, { dealt: 'x', killer: 1, taken: -1, pace: {}, evo: 5, adr: null, outage: [1], tickets: 1.5 }]) assert.equal(parseReport(bad), null, JSON.stringify(bad));
  const keys = Object.keys(GOOD) as (keyof Postmortem)[];
  for (const key of keys)
    for (const junk of [null, 'x', -1, Number.NaN, Infinity, {}, [[]], [null], [[1, 'x']], [[-1, 5]], [[9999, 5]], [[0, Infinity]], '__proto__', 1e300]) {
      const r = parseReport({ ...GOOD, [key]: junk });
      assert.ok(r, `${key} ${String(junk)}`);
      for (const other of keys) if (other !== key && !(key === 'taken' && other === 'lastTen')) assert.ok(r[other] !== undefined, `${key}=${JSON.stringify(junk)} 때문에 ${other} 가 없어졌다`);
      if (Array.isArray(junk) && r[key] !== undefined) assert.deepEqual(r[key], [], `${key} 의 이상한 줄이 남았다`);
      // 남은 것으로 그릴 때도 던지지 않는다
      causeOf(r.killer, 100); dealtRows(r.dealt ?? [], r.evo); paceBars(r, 100); verdictOf(r, { regex: 1 }, { won: true, time: 100 });
    }
  assert.equal(parseReport({ ...GOOD, dealt: Array.from({ length: 500 }, () => [0, 1]) })!.dealt, undefined, '목록보다 길면 버린다');
  assert.deepEqual(parseReport({ dealt: [[0, 5], [0, 9], [1, 0]] })!.dealt, [[0, 5]], '같은 번호는 하나만, 0 은 빼고');
  assert.equal(parseReport({ ...GOOD, killer: [-1, 0] })!.killer, undefined, '장애 알림에 닿을 수는 없다');
  assert.equal(parseReport({ ...GOOD, lastTen: 301 })!.lastTen, undefined, '받은 피해보다 많을 수 없다');
  assert.deepEqual(parseReport({ ...GOOD, evo: [[w('console_log'), 5]] })!.evo, [], '진화한 무기가 아니다');
  assert.equal(parseReport({ ...GOOD, outage: [1700, 1600] })!.outage, undefined);
});

test('회고: 원인은 적과 공격마다 문구가 있고, 이름 뒤의 조사가 맞는다', () => {
  assert.equal(causeOf(by('god_class', 'lane'), 374)!.head, '원인: God Class 의 돌진 · 6분 14초');
  assert.equal(causeOf(by('merge_hell', 'touch'), 751)!.head, '원인: 머지 지옥에 닿음 · 12분 31초');
  assert.equal(causeOf(by('spaghetti', 'lane'), 60)!.head, '원인: 스파게티 코드의 꼬인 호출 · 1분');
  assert.equal(causeOf([-1, HAZARD_KINDS.indexOf('blast') + 1], 900)!.head, '원인: 장애 알림 · 15분');
  assert.match(causeOf(by('monday', 'touch'), 1810)!.tip, /전면 장애/);
  assert.equal(causeOf(undefined, 100), null);
  // 언제인지 모르면 시각은 빼고 원인만
  assert.equal(causeOf(by('god_class', 'touch'), null)!.head, '원인: God Class 에 닿음');
  for (const id of ENEMY_IDS) {
    assert.ok(ENEMY_WHY[id].length >= 6 && ENEMY_WHY[id].length <= 24, `${id}: ${ENEMY_WHY[id]}`);
    for (const how of ['touch', ...HAZARD_KINDS] as const) assert.ok(causeOf(by(id, how), 5)!.head.includes(ENEMIES[id].name));
  }
  assert.equal(new Set(Object.values(ENEMY_WHY)).size, ENEMY_IDS.length, '적마다 다른 말');
  assert.equal(Object.keys(DODGE).length, HAZARD_KINDS.length + 1);
});

test('회고: 진화한 무기는 재료의 몫까지 한 줄로 합치고, 모두 더하면 준 피해의 합과 같다', () => {
  const dealt: Postmortem['dealt'] = [[d('canary'), 100], [d('night_owl'), 50], [d('monitoring'), 700], [d('regex'), 150]];
  const rows = dealtRows(dealt, []);
  assert.deepEqual(rows.map((r) => [r.name, r.hp, r.mvp]), [['24시간 모니터링', 850, true], ['정규표현식', 150, false]]);
  assert.equal(rows[0]!.from, '카나리아, 야근 부엉이');
  assert.equal(rows.reduce((s, r) => s + r.share, 0), 1);
  // 진화하자마자 끝나 진화한 무기의 피해가 없어도, 진화했다는 것(evo)으로 합친다
  assert.deepEqual(dealtRows([[d('console_log'), 10]], [[w('debugger'), 99]]).map((r) => [r.name, r.evolved]), [['디버거', true]]);
  // 진화하지 않았으면 재료는 저마다
  assert.deepEqual(dealtRows([[d('canary'), 1], [d('night_owl'), 2]], []).map((r) => r.name), ['야근 부엉이', '카나리아']);
  assert.deepEqual(dealtRows([], []), []);
});

test("회고: 막대는 여섯 개까지, 나머지는 '그 밖' 한 줄. 하나도 잃지 않는다", () => {
  const dealt = (['regex', 'ping_pong', 'hotfix', 'rollback', 'firewall', 'ai_agent', 'coffee', 'gc', 'event_queue', 'ctrl_x'] as DealtId[]).filter((id) => d(id) >= 0).map((id, i): [number, number] => [d(id), 1000 - i * 100]);
  const rows = dealtRows(dealt, []);
  assert.equal(rows.length, 7);
  assert.equal(rows[6]!.name, '그 밖');
  assert.equal(rows.reduce((s, r) => s + r.hp, 0), dealt.reduce((s, [, hp]) => s + hp, 0));
  assert.equal(rows.filter((r) => r.mvp).length, 1);
});

test('회고: 큰 수는 만·억으로 줄이고, 0 이 아닌 몫을 0% 라고 하지 않는다', () => {
  assert.deepEqual([0, 9_999, 10_000, 124_000, 99_999, 999_400, 3_400_000, 99_994_000, 120_000_000].map(shortNumber), ['0', '9,999', '1만', '12.4만', '10만', '99.9만', '340만', '9,999만', '1.2억']);
  assert.equal(shortNumber(Number.NaN), '0');
  assert.deepEqual([0, 0.001, 0.38, 1].map(percent), ['0%', '<1%', '38%', '100%']);
});

test('회고: 분마다 처치는 서른 칸이고, 일이 있었던 분에 표시가 있다', () => {
  const bars = paceBars(GOOD, 170);
  assert.equal(bars.length, 30);
  assert.deepEqual(bars.map((b) => b.h).slice(0, 4), [0.5, 1, 0.25, 0]);
  assert.deepEqual([bars[1]!.marks, bars[2]!.marks, bars[28]!.marks], [['✨'], ['📜'], ['🚨']]);
  assert.deepEqual(bars.map((b) => b.lived).slice(0, 4), [true, true, true, false]);
  assert.ok(paceBars({ ...GOOD, evo: [[w('debugger'), 1900]] }, 1900)[29]!.marks.includes('✨'), '30분 뒤의 일은 마지막 칸에');
  assert.deepEqual(paceBars({}, 100), []);
});

test('회고: 총평은 눈에 띄는 것 하나를, 사실과 맞게 말한다', () => {
  const v = (r: Partial<Postmortem>, up = {}, o = { won: false, time: 700 }): string | null => verdictOf(r, up, o);
  assert.match(v({ outage: [1680, 1747] }, {}, { won: true, time: 1800 })!, /1분 7초/);
  assert.match(v({ taken: 0 })!, /한 대도/);
  assert.equal(v({ taken: 0 }, {}, { won: false, time: 5 }), null, '시작하자마자 나간 판은 자랑이 아니다');
  assert.equal(v({ dealt: [[d('regex'), 62], [d('hotfix'), 38]], taken: 5 }), '한 무기가 60% 넘게 일했어요: 버스 팩터\u00a01');
  assert.match(v({ dealt: [[d('regex'), 96], [d('hotfix'), 4]], taken: 5 })!, /90%/);
  assert.equal(v({ dealt: [[d('regex'), 5]], taken: 5 }, {}, { won: false, time: 100 }), null, '무기가 하나뿐이면 당연하다');
  assert.match(v({ killer: by('bug', 'touch'), taken: 100, lastTen: 50 })!, /절반이 마지막 10초/);
  assert.equal(v({ killer: by('bug', 'touch'), taken: 100, lastTen: 49 }), null);
  assert.equal(v({ killer: by('bug', 'touch'), taken: 100, lastTen: 100 }, {}, { won: false, time: 9 }), null, '9초 만에 끝난 판은 갑작스러운 것이 당연하다');
  assert.equal(v({ taken: 100, lastTen: 80 }), null, '쓰러지지 않았으면 갑작스러운 장애가 아니다');
  assert.equal(v({}, { regex: 1, hotfix: 1, console_log: 3, coffee: 1, debugger: 1 }), '고치지 않은 무기 2개: 기술 부채');
  assert.match(v({ evo: [], taken: 9 })!, /진화 없이/);
  assert.equal(v({}), null, '회고가 없으면 아무 말도 하지 않는다');
});

test('쓰러진 때: 함께 하는 판에서 먼저 쓰러진 사람은 본 때, 보지 못했으면 모른다. 혼자이거나 마지막에 쓰러졌으면 판이 끝난 때', () => {
  assert.equal(fellAt(true, null, 300), 300);
  assert.equal(fellAt(true, 299.9, 300), 300);
  assert.equal(fellAt(false, 185.95, 745), 185.95);
  assert.equal(fellAt(false, null, 745), null, '쓰러진 뒤에 새로고침했다');
  assert.equal(fellAt(false, 744.95, 745), 745, '위의 버틴 시간과 1초 어긋나 보이지 않게');
});
