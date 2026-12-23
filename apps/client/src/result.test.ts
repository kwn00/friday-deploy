import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { STAGE_TIME } from '@friday-deploy/shared';
import { keptOnRestart, resultHead, resultRows } from './result';

test('결과 화면: 30분을 버티면 성공, 그 전에 쓰러지면 실패로 보인다', () => {
  assert.equal(resultHead(STAGE_TIME - 1, false, false).cleared, false);
  assert.equal(resultHead(STAGE_TIME - 1, false, false).title, 'Segmentation fault');
  for (const t of [STAGE_TIME, STAGE_TIME + 131]) {
    const head = resultHead(t, false, false);
    assert.equal(head.cleared, true, String(t));
    assert.doesNotMatch(head.title + head.sub, /fault|dumped|회고/, String(t));
    assert.match(head.sub, /버텼어요/);
  }
  // 관전만 한 사람과 모양이 이상한 값은 클리어로 보지 않는다
  assert.equal(resultHead(STAGE_TIME + 5, true, false).cleared, false);
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, undefined, null, '1800']) assert.equal(resultHead(bad as number, false, false).cleared, false, String(bad));
});

test('결과 화면: 도중에 들어온 사람과 관전한 사람에게도 그 판이 30분을 버텼으면 성공 화면을 보여 주되, 처음부터 버텼다고 하지 않는다 (1.1.1)', () => {
  const whole = resultHead(STAGE_TIME, false, true);
  assert.deepEqual(whole, resultHead(STAGE_TIME, false, false), '처음부터 한 사람의 화면은 그대로');
  // 도중에 들어온 사람: 시간은 본인이 함께 한 만큼이라 30분보다 짧다. 까닭을 적는다
  const late = resultHead(700, false, true);
  assert.deepEqual([late.cleared, late.restarted, late.title], [true, false, whole.title]);
  assert.match(late.sub, /함께 .*버텼어요.*들어온\s뒤부터/);
  const watched = resultHead(700, true, true);
  assert.deepEqual([watched.cleared, watched.title], [true, whole.title]);
  assert.match(watched.sub, /^동료가 .*버텼어요/);
  // 30분을 넘긴 뒤에 서버가 다시 시작돼도 클리어가 먼저다
  assert.deepEqual(resultHead(700, false, true, { kept: false }), late);
  assert.deepEqual(resultHead(700, true, true, { kept: false }), watched);
});

test('결과: 관전만 했는지와 어느 스테이지의 판인지는 서버가 준 것으로 정한다 (main.ts 에 이어 붙인 자리. 1.1.1)', () => {
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  // 쓰러진 뒤 새로고침한 화면은 캐릭터를 본 적이 없다: 화면의 기억으로 정하면 직접 한 판의 업적을 받지 못한다
  assert.match(main, /watched: msg\.unranked === 'watched',/);
  // 자리를 비운 사이 끝난 판의 결과는 사람 목록보다 먼저 온다: 업적을 보기 전에 스테이지를 맞춘다
  assert.match(main, /roomStage = rosterStage\(msg\.stage\) \?\? roomStage;\s+noteAchievements\(/);
});

test('결과 화면: index.html 의 처음 글자는 쓰러졌을 때의 것과 같다', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const head = resultHead(0, false, false);
  assert.ok(html.includes(`id="over-title" class="panel__title panel__title--danger">${head.title}<`));
  assert.ok(html.includes(`id="over-sub" class="panel__sub">${head.sub}<`));
});

test('결과 화면: 서버가 다시 시작돼서 끝난 판은 실패가 아니라 까닭을 알리고, 남은 기록만 기록했다고 말한다', () => {
  const kept = resultHead(300, false, false, { kept: true });
  assert.deepEqual([kept.cleared, kept.restarted], [false, true]);
  assert.doesNotMatch(kept.title + kept.sub, /fault|dumped|회고/);
  assert.match(kept.sub, /서버가 다시 시작돼서 여기까지 기록했어요/);
  const cut = resultHead(12, false, false, { kept: false });
  assert.equal(cut.title, kept.title);
  assert.match(cut.sub, /서버가 다시 시작돼서/);
  assert.doesNotMatch(cut.sub, /기록/);
  // 30분을 넘긴 판이면 클리어가 먼저다. 관전만 했으면 아니다
  assert.deepEqual(resultHead(STAGE_TIME, false, false, { kept: true }), resultHead(STAGE_TIME, false, false));
  assert.equal(resultHead(STAGE_TIME, true, false, { kept: false }).restarted, true);

  assert.equal(keptOnRestart(true, undefined), true);
  for (const why of ['pending', 'notBest']) assert.equal(keptOnRestart(false, why), true, why);
  // 순위표 밖은 저장되지 않았을 수도 있고, 이유가 없으면 모르는 것이다
  for (const why of ['short', 'watched', 'late', 'outside', undefined, null, 1, 'toString']) assert.equal(keptOnRestart(false, why), false, String(why));
});

test('결과 화면: 전면 장애를 이기고 끝난 판은 무중단 배포다 (1.2.0)', () => {
  const won = resultHead(STAGE_TIME, false, true, undefined, true);
  assert.deepEqual([won.cleared, won.restarted, won.title, won.sub], [true, false, 'Zero downtime', '무중단 배포! 월요일엔 커피부터 마셔요']);
  assert.match(resultHead(700, false, true, undefined, true).sub, /함께 무중단 배포.*들어온\s뒤부터/);
  assert.match(resultHead(700, true, true, undefined, true).sub, /^동료가/);
  assert.equal(resultHead(STAGE_TIME, false, true).title, 'Deploy succeeded', '못 이기고 버틴 판은 그대로');
});

test('결과 화면: 막 떴을 때의 누르기와 누르고 있던 Enter 로 다음 판이 시작되지 않는다 (main.ts 에 이어 붙인 자리. 1.2.0)', () => {
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  const guard = main.slice(main.indexOf('function guardResult('), main.indexOf('함께 하던 방이 서버와 함께 사라졌으면 돌아갈 대기실이 없다'));
  assert.match(guard, /guardedAt = performance\.now\(\);\s+offersReadyAt = guardedAt \+ OFFER_GUARD_MS/);
  assert.match(guard, /performance\.now\(\) >= offersReadyAt\) return;\s+e\.preventDefault\(\);/);
  assert.match(guard, /e\.repeat && \(e\.key === 'Enter' \|\| e\.key === ' '\)\) e\.preventDefault\(\)/);
  assert.match(main, /if \(next === 'over'\) guardResult\(\);/);
});

test('결과의 세 숫자: 쉬운 이름과 쉼표로 적는다. 관전만 한 사람에게 버틴 시간이라고 하지 않는다', () => {
  assert.deepEqual(resultRows({ time: 1800.9, kills: 19107, level: 75 }, false), [['버틴 시간', '30:00'], ['잡은 버그', '19,107'], ['레벨', '75']]);
  assert.deepEqual(resultRows({ time: 61, kills: 0, level: 1 }, true)[0], ['지켜본 시간', '01:01']);
  assert.deepEqual(resultRows({ time: Number.NaN, kills: undefined as unknown as number, level: -1 }, false).map((r) => r[1]), ['00:00', '0', '0']);
});
