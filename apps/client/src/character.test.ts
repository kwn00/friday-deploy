import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHARACTERS, CHARACTER_IDS, DEFAULT_CHARACTER } from '@friday-deploy/shared';
import { emptyProgress } from './achievements';
import { boardCharacters, characterLabel, characterLine, characterOptions, characterTip, readCharacter, rosterCharacter } from './character';
import { CHARACTER_COLORS, DEV_A, DEV_B, PAL, devArt } from './art';

test('캐릭터 고르기: 진행이 없으면 모두 열려 있고, 처음 진행에서는 신입만 열려 있다 (잠긴 것은 여는 방법을 보인다)', () => {
  assert.deepEqual(characterOptions().map((o) => [o.id, o.index, o.locked]), CHARACTER_IDS.map((id, i) => [id, i, false]));
  const opts = characterOptions(emptyProgress());
  for (const o of opts) {
    assert.equal(o.locked, o.id !== DEFAULT_CHARACTER, o.id);
    assert.equal(o.how === '', !o.locked, o.id);
    assert.ok(o.icon && o.name && o.short && o.blurb, o.id);
    assert.match(characterTip(o), o.locked ? /^🔒 .+\n여는 방법: / : /\n/);
  }
});

test('캐릭터 고르기: 기억한 값이 이상하거나 잠겼으면 신입', () => {
  const p = emptyProgress();
  assert.equal(readCharacter('senior'), 'senior');
  assert.equal(readCharacter('senior', p), DEFAULT_CHARACTER, '잠긴 캐릭터');
  p.a.add('office_30');
  assert.equal(readCharacter('senior', p), 'senior');
  for (const bad of [null, undefined, '', 'nope', '0', 'toString', '__proto__']) assert.equal(readCharacter(bad), DEFAULT_CHARACTER, String(bad));
});

test('캐릭터: 사람 목록의 값은 목록에 있는 것만, 이름과 아이콘은 우리 목록의 것', () => {
  assert.deepEqual(rosterCharacter('devops'), { id: 'devops', icon: CHARACTERS.devops.icon, name: CHARACTERS.devops.name });
  for (const bad of [0, null, undefined, 'nope', { id: 'devops' }, '<b>']) assert.equal(rosterCharacter(bad), null, String(bad));
  assert.equal(characterLabel('senior'), `${CHARACTERS.senior.icon} ${CHARACTERS.senior.name}`);
  assert.equal(characterLine('senior'), `${CHARACTERS.senior.icon} ${CHARACTERS.senior.name} · ${CHARACTERS.senior.blurb}`);
});

test('캐릭터 그림: 신입은 지금 그림 그대로, 나머지는 팔레트에 있는 색으로 바꾼 그림이고 서로 다르다', () => {
  assert.deepEqual(devArt(DEV_A, 'junior'), DEV_A);
  const seen = new Set<string>();
  for (const id of CHARACTER_IDS) {
    for (const v of Object.values(CHARACTER_COLORS[id])) assert.ok(PAL[v], `${id}: ${v}`);
    for (const rows of [DEV_A, DEV_B]) {
      const art = devArt(rows, id);
      assert.deepEqual(art.map((r) => r.length), rows.map((r) => r.length), id);
    }
    seen.add(devArt(DEV_A, id).join('\n'));
  }
  assert.equal(seen.size, CHARACTER_IDS.length, '캐릭터마다 그림이 다르다');
});

test('순위표 캐릭터: 이름 수와 맞으면 그대로, 아니면(0.9.0 전 기록·이상한 값) 모두 신입', () => {
  assert.deepEqual(boardCharacters(['senior', 'devops'], 2), ['senior', 'devops']);
  assert.deepEqual(boardCharacters(undefined, 2), ['junior', 'junior']);
  assert.deepEqual(boardCharacters(['senior'], 2), ['junior', 'junior']);
  assert.deepEqual(boardCharacters(['ceo' as never], 1), ['junior']);
});
