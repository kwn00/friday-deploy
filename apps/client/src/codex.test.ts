import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENEMY_IDS, EVOLUTIONS, PASSIVE_IDS, UPGRADE_IDS, WEAPON_IDS } from '@friday-deploy/shared';
import { codexProgress, codexSections, emptyCodex, mergeCodex, parseCodex, recipeText, recordEnemies, recordUpgrades, serializeCodex } from './codex';

test('도감: 가진 무기·진화·패시브를 적고, 새로 적은 것이 있을 때만 true', () => {
  const c = emptyCodex();
  assert.equal(recordUpgrades(c, { console_log: 3, coffee: 1 }), true);
  assert.deepEqual([...c.u].sort(), ['coffee', 'console_log']);
  assert.equal(recordUpgrades(c, { console_log: 8, coffee: 5 }), false, '이미 적은 것');
  assert.equal(recordUpgrades(c, { debugger: 1, test_coverage: 0 }), true);
  assert.ok(c.u.has('debugger') && !c.u.has('test_coverage'), '단계 0 은 가진 것이 아니다');
  assert.equal(recordUpgrades(c, { nope: 1 } as never), false, '모르는 id 는 버린다');
});

test('도감: 스냅샷의 적 목록([id, 종류 번호, ...])에서 본 버그를 적는다. 모르는 번호는 버린다', () => {
  const c = emptyCodex();
  assert.equal(recordEnemies(c, [[1, 0, 0, 0, 0, 0], [2, 0, 5, 5, 0, 0], [3, 3, 0, 0, 1, 0]]), true);
  assert.deepEqual([...c.e], [ENEMY_IDS[0], ENEMY_IDS[3]]);
  assert.equal(recordEnemies(c, [[4, 0, 0, 0, 0, 0]]), false);
  assert.equal(recordEnemies(c, [[5, 250, 0, 0, 0, 0], [6, -1, 0, 0, 0, 0]]), false);
});

test('도감: 저장한 것을 그대로 다시 읽는다. 망가졌거나 모르는 형식·id 는 버린다', () => {
  const c = emptyCodex();
  recordUpgrades(c, { agi: 1, ctrl_x: 2, snapshot: 1 });
  recordEnemies(c, [[1, 2, 0, 0, 0, 0]]);
  const raw = serializeCodex(c);
  assert.equal(raw, JSON.stringify({ v: 1, u: ['ctrl_x', 'agi', 'snapshot'], e: [ENEMY_IDS[2]] }), '정의 순서로');
  const back = parseCodex(raw);
  assert.deepEqual([...back.u], ['ctrl_x', 'agi', 'snapshot']);
  assert.deepEqual([...back.e], [ENEMY_IDS[2]]);
  for (const bad of [null, '', '{', 'null', '3', '[]', '{"v":2,"u":["agi"]}', '{"u":["agi"]}']) {
    const x = parseCodex(bad);
    assert.equal(x.u.size + x.e.size, 0, String(bad));
  }
  const mixed = parseCodex(JSON.stringify({ v: 1, u: ['agi', 'nope', 3, null, '__proto__'], e: 'bug' }));
  assert.deepEqual([...mixed.u], ['agi']);
  assert.equal(mixed.e.size, 0);
});

test('도감: 다른 탭이 저장한 것과 합치면 어느 쪽도 잃지 않는다. 망가졌거나 모르는 형식은 아무것도 바꾸지 않는다', () => {
  // 탭 1 은 먼저 열려 있었고, 그사이 탭 2 가 롤백과 버그 하나를 저장했다
  const tab1 = parseCodex(null);
  recordUpgrades(tab1, { console_log: 1 });
  const tab2 = emptyCodex();
  recordUpgrades(tab2, { rollback: 3 });
  recordEnemies(tab2, [[1, 3, 0, 0, 0, 0]]);
  const stored = serializeCodex(tab2);
  assert.equal(mergeCodex(tab1, parseCodex(stored)), true);
  assert.deepEqual([[...tab1.u].sort(), [...tab1.e]], [['console_log', 'rollback'], [ENEMY_IDS[3]]]);
  assert.equal(mergeCodex(tab1, parseCodex(stored)), false, '더할 것이 없으면 false');
  const before = serializeCodex(tab1);
  for (const bad of [null, '', '{', 'null', '[]', '{"v":2,"u":["agi"]}', '{"v":1,"u":["nope"],"e":"x"}']) {
    assert.equal(mergeCodex(tab1, parseCodex(bad)), false, String(bad));
    assert.equal(serializeCodex(tab1), before, String(bad));
  }
});

test('도감 화면: 무기·진화·패시브·버그 묶음, 모두 합치면 아이템과 버그의 수. 찾지 못한 것은 ??? (진화는 재료만)', () => {
  const c = emptyCodex();
  const secs = codexSections(c);
  assert.deepEqual(secs.map((s) => s.title), ['무기', '진화', '패시브', '버그']);
  assert.deepEqual(secs.map((s) => s.total), [WEAPON_IDS.length - EVOLUTIONS.length, EVOLUTIONS.length, PASSIVE_IDS.length, ENEMY_IDS.length]);
  assert.deepEqual(codexProgress(c), { found: 0, total: UPGRADE_IDS.length + ENEMY_IDS.length });
  for (const s of secs) for (const x of s.entries) {
    assert.equal(x.found, false);
    assert.equal(x.name, '???');
    assert.equal(x.icon, '❔');
  }
  assert.equal(secs[0]!.entries[0]!.text, '', '찾지 못한 무기는 설명이 없다');
  assert.equal(secs[1]!.entries.find((x) => x.id === 'copy_paste')!.text, '재료: ✂️ Ctrl+X 최대 단계 + 📋 Stack Overflow');
  assert.equal(secs[1]!.entries.find((x) => x.id === 'monitoring')!.text, '재료: 🐤 카나리아 + 🦉 야근 부엉이 (둘 다 최대 단계)');

  recordUpgrades(c, { ctrl_x: 1, copy_paste: 1 });
  recordEnemies(c, [[1, ENEMY_IDS.indexOf('bug'), 0, 0, 0, 0]]);
  const after = codexSections(c);
  const cut = after[0]!.entries.find((x) => x.id === 'ctrl_x')!;
  assert.deepEqual([cut.found, cut.icon, cut.name], [true, '✂️', 'Ctrl+X']);
  assert.match(after[1]!.entries.find((x) => x.id === 'copy_paste')!.text, /재료: ✂️ Ctrl\+X 최대 단계 \+ 📋 Stack Overflow/);
  assert.deepEqual(after.map((s) => s.found), [1, 1, 0, 1]);
  assert.deepEqual(codexProgress(c).found, 3);
  const bug = after[3]!.entries.find((x) => x.id === 'bug')!;
  assert.deepEqual([bug.icon, bug.name], ['🐛', '버그']);
});

test('도감: 진화마다 재료 문구가 있다', () => {
  for (const e of EVOLUTIONS) assert.ok(recipeText(e.id).length > 0, e.id);
  assert.equal(recipeText('ctrl_x'), '');
});
