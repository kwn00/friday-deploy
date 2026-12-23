import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENEMIES, ENEMY_IDS, HAZARD_KINDS } from '@friday-deploy/shared';
import { DEATH_CALM_MS, DEATH_HOLD, DEATH_MS, DEATH_ZOOM, MONDAY_MS, SKIP_AFTER, WIN_CALM_MS, WIN_MS, chainDelay, countdownOf, crossed, dawnAlpha, deathFrame, killerOf, stackTrace, winFrame } from './scene-time';

test('새벽빛: 25분부터 1분마다 0.03 씩 다섯 단계, 뚝 바뀌지 않고 밝아지기만 한다', () => {
  assert.equal(dawnAlpha(24 * 60 + 59), 0);
  assert.deepEqual([25, 26, 27, 28, 29].map((m) => Number(dawnAlpha(m * 60 + 30).toFixed(3))), [0.03, 0.06, 0.09, 0.12, 0.15]);
  assert.equal(Number(dawnAlpha(31 * 60).toFixed(3)), 0.15, '30분 뒤에도 그대로');
  let was = 0;
  for (let t = 1490; t < 1900; t += 0.05) {
    const a = dawnAlpha(t);
    assert.ok(a >= was && a - was < 0.001, `${t.toFixed(2)}초`);
    was = a;
  }
});

test('숫자 세기: 29:50 에 10, 29:59 에 1, 30:00 에 끝', () => {
  assert.deepEqual([1789.9, 1790, 1790.5, 1791, 1799, 1799.95, 1800, 1806].map(countdownOf), [0, 10, 10, 9, 1, 1, 0, 0]);
});

test('지난 시각: 막 지난 것만 알리고, 오래 건너뛴 것(다시 붙음)은 지난 일이다', () => {
  assert.ok(crossed(1669.95, 1670, 1670));
  assert.ok(!crossed(1670, 1670.05, 1670), '한 번만');
  assert.ok(!crossed(1500, 1700, 1670));
});

test('30:00 의 물결: 600px/초로 퍼진다 (화면 끝까지 0.6초 안)', () => {
  assert.equal(chainDelay(0), 0);
  assert.equal(chainDelay(300), 500);
});

test('이긴 장면: 4.5초(동작 줄이기 1.5초). 제목이 먼저, 기록 네 줄이 차례로, 해는 끝까지 떠오르기만 한다', () => {
  assert.equal(winFrame(WIN_MS - 1, false).done, false);
  assert.equal(winFrame(WIN_MS, false).done, true);
  assert.equal(winFrame(0, false).title, false);
  assert.deepEqual([900, 1100, 1500, 2000, 2400].map((t) => winFrame(t, false).lines), [0, 1, 2, 3, 4]);
  assert.equal(winFrame(600, false).scale, 1);
  let sun = 0;
  for (let t = 0; t <= WIN_MS; t += 16) {
    const f = winFrame(t, false);
    assert.ok(f.sun >= sun && f.scale >= 1 && f.scale <= 1.5);
    sun = f.sun;
  }
  const calm = winFrame(0, true);
  assert.deepEqual([calm.scale, calm.title, calm.lines], [1, true, 4], '동작 줄이기: 튀어나오지 않고 바로');
  assert.equal(winFrame(WIN_CALM_MS, true).done, true);
});

test('쓰러지는 장면: 90ms 멈춤 → 1.8배와 흑백 → 동그라미 → 네 줄, 1.5초', () => {
  assert.deepEqual(deathFrame(DEATH_HOLD, false, false), { zoom: 1, gray: 0, mark: false, lines: 0, white: 0, done: false });
  const end = deathFrame(DEATH_MS - 1, false, false);
  assert.deepEqual([end.zoom, end.gray, end.mark, end.lines, end.done], [DEATH_ZOOM, 1, true, 4, false]);
  assert.equal(deathFrame(DEATH_MS, false, false).done, true);
  assert.ok(SKIP_AFTER === 300);
  const calm = deathFrame(0, true, false);
  assert.deepEqual([calm.zoom, calm.gray, calm.lines], [1, 1, 4], '동작 줄이기: 확대 없이');
  assert.equal(deathFrame(DEATH_CALM_MS, true, false).done, true);
});

test('월요일 아침에 쓰러진 장면: 회색이 아니라 흰 빛으로 1초', () => {
  const f = deathFrame(700, false, true);
  assert.deepEqual([f.gray, f.zoom, f.white, f.lines], [0, 1, 1, 1]);
  assert.equal(deathFrame(MONDAY_MS, false, true).done, true);
  for (let t = 0; t < 1000; t += 20) assert.equal(deathFrame(t, true, true).zoom, 1);
});

test('스택 추적: 적 × 공격 모두 네 줄이 나오고, 설계의 예와 같다', () => {
  assert.deepEqual(stackTrace([ENEMY_IDS.indexOf('merge_hell'), 0], 751), ['Segmentation fault (core dumped)', `at 머지 지옥.touch (merge_hell.ts:${ENEMIES.merge_hell.hp})`, 'at 나.move (you.ts:1)', 'uptime 12:31']);
  for (let e = -1; e < ENEMY_IDS.length; e++) {
    for (let how = 0; how <= HAZARD_KINDS.length; how++) {
      const lines = stackTrace([e, how], 100);
      assert.equal(lines.length, 4);
      assert.ok(lines.every((l) => l.length < 60 && !/undefined|NaN/.test(l)), lines.join(' / '));
    }
  }
});

test('스택 추적: 모양이 이상한 killer 를 받아도 장면이 나온다', () => {
  for (const bad of [undefined, null, 'x', [], [1], [999, 0], [0, 99], [1.5, 0], ['a', 'b'], [-2, 0]]) {
    assert.equal(killerOf(bad), null, JSON.stringify(bad));
    assert.equal(stackTrace(bad, 0).length, 4);
  }
});
