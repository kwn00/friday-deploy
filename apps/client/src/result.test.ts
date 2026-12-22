import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { STAGE_TIME } from '@friday-deploy/shared';
import { resultHead } from './result';

test('결과 화면: 30분을 버티면 성공, 그 전에 쓰러지면 실패로 보인다', () => {
  assert.equal(resultHead(STAGE_TIME - 1, false).cleared, false);
  assert.equal(resultHead(STAGE_TIME - 1, false).title, 'Segmentation fault');
  for (const t of [STAGE_TIME, STAGE_TIME + 131]) {
    const head = resultHead(t, false);
    assert.equal(head.cleared, true, String(t));
    assert.doesNotMatch(head.title + head.sub, /fault|dumped|회고/, String(t));
    assert.match(head.sub, /버텼어요/);
  }
  // 관전만 한 사람과 모양이 이상한 값은 클리어로 보지 않는다
  assert.equal(resultHead(STAGE_TIME + 5, true).cleared, false);
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, undefined, null, '1800']) assert.equal(resultHead(bad as number, false).cleared, false, String(bad));
});

test('결과 화면: index.html 의 처음 글자는 쓰러졌을 때의 것과 같다', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const head = resultHead(0, false);
  assert.ok(html.includes(`id="over-title" class="panel__title panel__title--danger">${head.title}<`));
  assert.ok(html.includes(`id="over-sub" class="panel__sub">${head.sub}<`));
});
