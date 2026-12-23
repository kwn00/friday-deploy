import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENEMIES, ENEMY_IDS, FIELD_ITEM_KINDS, SHOT_KINDS } from '@friday-deploy/shared';
import { CHARACTER_ART, ENEMY_ALT, ENEMY_ART, ENEMY_CAST, GEM_ART, ITEM_ART, MISC_ART, PAL, SHOT_ART } from './art';

const all: [string, readonly string[]][] = [
  ...Object.entries(CHARACTER_ART).flatMap(([k, v]) => v.map((f, i): [string, string[]] => [`dev ${k} ${i}`, f])),
  ...Object.entries(ENEMY_ART).map(([k, v]): [string, string[]] => [`enemy ${k}`, v]),
  ...Object.entries(ENEMY_ALT).map(([k, v]): [string, string[]] => [`enemy ${k} 두 번째 장면`, v]),
  ...Object.entries(ENEMY_CAST).map(([k, v]): [string, string[]] => [`enemy ${k} 시전`, v]),
  ...Object.entries(SHOT_ART).map(([k, v]): [string, string[]] => [`shot ${k}`, v]),
  ...Object.entries(ITEM_ART).map(([k, v]): [string, string[]] => [`item ${k}`, v]),
  ...Object.entries(MISC_ART).map(([k, v]): [string, string[]] => [k, v]),
  ...GEM_ART.map((v, i): [string, string[]] => [`gem ${i}`, v]),
];

test('art: 모든 그림은 직사각형이고 팔레트에 있는 색만 쓴다', () => {
  for (const [name, rows] of all) {
    assert.ok(rows.length > 0, name);
    const w = rows[0]!.length;
    for (const row of rows) {
      assert.equal(row.length, w, `${name}: 줄마다 폭이 같아야 한다 (${JSON.stringify(row)})`);
      for (const ch of row) assert.ok(ch === '.' || Object.hasOwn(PAL, ch), `${name}: 팔레트에 없는 글자 ${ch}`);
    }
    assert.ok(rows.some((r) => /[^.]/.test(r)), `${name}: 비어 있다`);
  }
});

test('art: 적·투사체·필드 아이템은 종류마다 그림이 있다 (새 종류를 빠뜨리지 않는다)', () => {
  for (const id of ENEMY_IDS) assert.ok(ENEMY_ART[id], id);
  for (const k of SHOT_KINDS) assert.ok(SHOT_ART[k], k);
  for (const k of FIELD_ITEM_KINDS) assert.ok(ITEM_ART[k], k);
});

test('art: 적의 그림 폭은 서버의 몸 크기(반지름)와 맞는다 (보이는 크기 = 맞는 크기)', () => {
  for (const id of ENEMY_IDS) {
    const w = ENEMY_ART[id][0]!.length;
    const r = ENEMIES[id].r;
    assert.ok(w >= r * 1.6 && w <= r * 2.4, `${id}: 폭 ${w}px, 반지름 ${r}px`);
  }
});

test('art: 적의 두 번째 장면은 첫 장면과 크기가 같고, 실제로 다르다 (번갈아 그려도 흔들리지 않는다)', () => {
  for (const id of ENEMY_IDS) {
    const a = ENEMY_ART[id];
    const b = ENEMY_ALT[id];
    assert.equal(b.length, a.length, `${id}: 높이`);
    assert.equal(b[0]!.length, a[0]!.length, `${id}: 폭`);
    assert.notDeepEqual(b, a, `${id}: 두 장면이 같다`);
  }
});

test('art: 예고하고 때리는 적은 모두 시전하는 장면이 있고, 첫 장면과 크기가 같고 다르게 생겼다', () => {
  const attackers = [...ENEMY_IDS.filter((id) => ENEMIES[id].boss && id !== 'monday'), 'goto', 'stack_trace', 'oom'] as const;
  for (const id of attackers) {
    const cast = ENEMY_CAST[id];
    assert.ok(cast, id);
    assert.deepEqual([cast.length, cast[0]!.length], [ENEMY_ART[id].length, ENEMY_ART[id][0]!.length], id);
    assert.notDeepEqual(cast, ENEMY_ART[id], id);
  }
});

test('art: 경험치는 색뿐 아니라 크기와 모양으로도 가려진다 (색칠된 폭 5 · 7 · 9칸)', () => {
  const width = (rows: readonly string[]): number => Math.max(...rows.map((r) => Array.from(r).filter((c) => c !== '.' && c !== 'k').length));
  assert.deepEqual(GEM_ART.map(width), [5, 7, 9]);
});

test('art: 붉은 구슬은 적의 탄뿐이다 — 디버거의 중단점과 경험치에는 빨강을 쓰지 않는다', () => {
  for (const [what, rows] of [['breakpoint', SHOT_ART.breakpoint], ...GEM_ART.map((g, i): [string, string[]] => [`gem ${i}`, g])] as [string, string[]][])
    assert.doesNotMatch(rows.join(''), /[eErR]/, what);
});
