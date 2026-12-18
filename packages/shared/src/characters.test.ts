import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CHARACTERS,
  CHARACTER_IDS,
  DEFAULT_CHARACTER,
  PLAYER_BASE_HP,
  addPlayer,
  armorOf,
  characterAt,
  characterIndex,
  charMods,
  cooldownMultOf,
  createWorld,
  growthOf,
  maxHpOf,
  mightOf,
  moveSpeedOf,
  parseClientMsg,
  pickupOf,
  setCharacter,
  type CharacterId,
} from './index';

test('캐릭터: 신입 개발자가 0번(기본값)이고 0.9.0 전과 같은 능력치다', () => {
  assert.equal(DEFAULT_CHARACTER, 'junior');
  assert.equal(CHARACTER_IDS[0], 'junior');
  assert.deepEqual(CHARACTERS.junior.mods, {});
  const none = { up: {} };
  const junior = { up: {}, char: 'junior' as CharacterId };
  for (const f of [maxHpOf, moveSpeedOf, mightOf, cooldownMultOf, pickupOf, armorOf, growthOf]) assert.equal(f(junior), f(none), f.name);
  assert.equal(maxHpOf(junior), PLAYER_BASE_HP);
});

test('캐릭터: 모두 이름·짧은 이름·아이콘·설명이 있고, 신입 말고는 장점과 단점이 함께 있다', () => {
  for (const id of CHARACTER_IDS) {
    const d = CHARACTERS[id];
    assert.ok(d.name && d.short && d.icon && d.blurb, id);
    assert.ok(d.short.length <= 5, `${id}: 타일에 들어가는 짧은 이름`);
    if (id === DEFAULT_CHARACTER) continue;
    const m = d.mods;
    // 좋아지는 것과 나빠지는 것이 하나 이상씩 (확실히 더 센 캐릭터가 없게)
    const good = [m.hp! > 1, m.speed! > 1, m.armor! > 0, m.cd! < 1, m.pickup! > 1, m.growth! > 1, m.might! > 1].some(Boolean);
    const bad = [m.hp! < 1, m.speed! < 1, m.armor! < 0, m.cd! > 1, m.pickup! < 1, m.growth! < 1, m.might! < 1].some(Boolean);
    assert.ok(good && bad, id);
  }
});

test('캐릭터: 능력치 배율이 계산에 들어간다', () => {
  const of = (char: CharacterId, up = {}) => ({ up, char });
  assert.ok(Math.abs(maxHpOf(of('senior')) - PLAYER_BASE_HP * 1.4) < 1e-9);
  assert.equal(armorOf(of('senior')), armorOf({ up: {} }) + 1);
  assert.ok(moveSpeedOf(of('senior')) < moveSpeedOf(of('junior')));
  assert.ok(moveSpeedOf(of('startup')) > moveSpeedOf(of('junior')));
  assert.ok(cooldownMultOf(of('startup')) < cooldownMultOf(of('junior')));
  assert.ok(maxHpOf(of('startup')) < maxHpOf(of('junior')));
  assert.ok(pickupOf(of('devops')) > pickupOf(of('junior')));
  assert.ok(growthOf(of('devops')) > growthOf(of('junior')));
  assert.ok(mightOf(of('devops')) < mightOf(of('junior')));
  // 강화와 함께여도 배율이 그대로 곱해진다
  assert.ok(mightOf(of('devops', { stack_overflow: 3 })) < mightOf(of('junior', { stack_overflow: 3 })));
  // 모르는 값은 기본 캐릭터
  assert.deepEqual(charMods('nope'), {});
  assert.deepEqual(charMods(undefined), {});
});

test('캐릭터: 통신 번호는 목록의 번호만 받는다', () => {
  for (const [i, id] of CHARACTER_IDS.entries()) {
    assert.equal(characterAt(i), id);
    assert.equal(characterIndex(id), i);
  }
  for (const bad of [-1, CHARACTER_IDS.length, 1.5, '1', null, undefined, NaN]) assert.equal(characterAt(bad), undefined, String(bad));
});

test('캐릭터: 판에 들어갈 때 고른 캐릭터의 체력으로 시작하고, 시작 전(틱 0)에만 바꿀 수 있다', () => {
  const world = createWorld(1);
  const p = addPlayer(world, 'a', false, undefined, 'senior');
  assert.equal(p.char, 'senior');
  assert.equal(p.hp, maxHpOf(p));
  assert.ok(Math.abs(p.hp - PLAYER_BASE_HP * 1.4) < 1e-9);
  assert.equal(setCharacter(world, p.id, 'startup'), true);
  assert.equal(p.char, 'startup');
  assert.equal(p.hp, maxHpOf(p), '바꾸면 체력도 그 캐릭터의 최대로');
  assert.equal(setCharacter(world, p.id, 'startup'), false, '같은 값');
  assert.equal(setCharacter(world, p.id, 'nope' as CharacterId), false, '목록 밖');
  world.tick = 1;
  assert.equal(setCharacter(world, p.id, 'senior'), false, '판이 시작된 뒤에는 바꿀 수 없다');
  assert.equal(p.char, 'startup');
  const q = addPlayer(world, 'b', false, undefined, 'hacker' as CharacterId);
  assert.equal(q.char, DEFAULT_CHARACTER, '목록 밖은 기본 캐릭터');
});

test('parseClientMsg: hello 의 캐릭터와 대기실의 char 는 목록의 번호만 받는다', () => {
  const tok = 'a'.repeat(24);
  const hello = (extra: string): string => `{"t":"hello","v":19,"token":"${tok}","name":"a","mode":"solo"${extra}}`;
  assert.deepEqual(parseClientMsg(hello('')), { t: 'hello', v: 19, token: tok, name: 'a', mode: 'solo' });
  for (let i = 0; i < CHARACTER_IDS.length; i++) {
    assert.deepEqual(parseClientMsg(hello(`,"char":${i}`)), { t: 'hello', v: 19, token: tok, name: 'a', mode: 'solo', char: i });
    assert.deepEqual(parseClientMsg(`{"t":"char","choice":${i}}`), { t: 'char', choice: i });
  }
  for (const bad of [`${CHARACTER_IDS.length}`, '-1', '1.5', '"senior"', 'null']) {
    assert.equal(parseClientMsg(hello(`,"char":${bad}`)), null, bad);
    assert.equal(parseClientMsg(`{"t":"char","choice":${bad}}`), null, bad);
  }
  assert.equal(parseClientMsg('{"t":"char"}'), null);
});
