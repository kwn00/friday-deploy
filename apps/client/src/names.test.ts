import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NAME_MAX_LEN, sanitizeName } from '@friday-deploy/shared';
import { NAME_JOBS, NAME_MOODS, ownName, randomName } from './names';

test('이름 짓기: 어떤 조합도 열두 글자 안이고, 서버가 이름을 정리해도 글자가 바뀌지 않는다', () => {
  assert.deepEqual([NAME_MOODS.length, NAME_JOBS.length], [12, 12]);
  assert.equal(new Set([...NAME_MOODS, ...NAME_JOBS]).size, 24, '겹치는 말이 없다');
  const seen = new Set<string>();
  for (let a = 0; a < 12; a++) {
    for (let b = 0; b < 12; b++) {
      for (const n of [0, 0.5, 0.9999999]) {
        const rolls = [(a + 0.5) / 12, (b + 0.5) / 12, n];
        const name = randomName(() => rolls.shift()!);
        assert.match(name, /^[가-힣]+ [가-힣]+ [1-9]\d?$/);
        assert.ok(name.length <= NAME_MAX_LEN, `${name}: ${name.length}자`);
        assert.equal(sanitizeName(name), name);
        seen.add(name);
      }
    }
  }
  assert.equal(seen.size, 12 * 12 * 3);
});

test('이름 짓기: 난수의 양 끝에서도 이름이 나온다', () => {
  assert.equal(randomName(() => 0), `${NAME_MOODS[0]} ${NAME_JOBS[0]} 1`);
  assert.equal(randomName(() => 1 - 2 ** -53), `${NAME_MOODS[11]} ${NAME_JOBS[11]} 99`);
  assert.notEqual(randomName(), '');
});

test("이름 짓기: 비웠거나, 1.1.1 이 저장해 둔 'anonymous' 이거나, 걸러지는 글자뿐이면 이름이 없는 것이다", () => {
  for (const raw of [null, '', '   ', 'anonymous', ' anonymous ', '🔥🔥', '\u3164']) assert.equal(ownName(raw), '', JSON.stringify(raw));
  assert.equal(ownName(' 지우 '), '지우');
  assert.equal(ownName('지우🔥'), sanitizeName('지우🔥'));
  assert.equal(ownName('anonymous 2'), 'anonymous 2');
  assert.equal(ownName(randomName(() => 0.5)), randomName(() => 0.5));
});
