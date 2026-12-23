import assert from 'node:assert/strict';
import { test } from 'node:test';
import { STAGE_TIME } from '@friday-deploy/shared';
import { compareBest, goalOf, noteBest, spanText, type Best } from './best';

const run = (time: number, kills = 100, level = 10): Best => ({ time, kills, level });

test('내 최고: 순위표와 같은 규칙으로 견준다 (30분까지는 시간, 30분을 버틴 판끼리는 처치 수)', () => {
  assert.ok(compareBest(run(700), run(699, 9999)) > 0);
  assert.ok(compareBest(run(700, 5), run(700, 4)) > 0);
  assert.ok(compareBest(run(STAGE_TIME, 5000), run(STAGE_TIME + 30, 4999)) > 0, '30분 뒤의 몇 초보다 처치 수가 먼저');
  assert.ok(compareBest(run(STAGE_TIME + 2, 5000), run(STAGE_TIME + 1, 5000)) > 0);
  assert.equal(compareBest(run(700), run(700)), 0);
});

test('내 최고: 새 기록만 저장하고, 다른 스테이지와 갈래의 기록은 그대로 둔다', () => {
  const first = noteBest(null, 'solo', run(300));
  assert.equal(first.best, null);
  assert.deepEqual(JSON.parse(first.save!), { v: 1, 'solo-office': run(300) });
  const base = noteBest(first.save, 'coop-basement', run(50)).save!;
  assert.deepEqual(noteBest(base, 'solo', run(299)), { best: run(300), save: null });
  assert.deepEqual(noteBest(base, 'solo', run(300)), { best: run(300), save: null }, '같으면 새 기록이 아니다');
  const next = noteBest(base, 'solo', run(301));
  assert.deepEqual(next.best, run(300));
  assert.deepEqual(JSON.parse(next.save!), { v: 1, 'solo-office': run(301), 'coop-basement': run(50) });
});

test('내 최고: 망가진 값과 이상한 결과', () => {
  for (const raw of ['', '{', '[]', '5', 'null', '{"v":2,"solo-office":{"time":9e9,"kills":1,"level":1}}', '{"v":1,"solo-office":{"time":"900","kills":1,"level":1}}', '{"v":1,"solo-office":null}']) {
    const r = noteBest(raw, 'solo', run(10));
    assert.equal(r.best, null, raw);
    assert.deepEqual(JSON.parse(r.save!)['solo-office'], run(10), raw);
  }
  for (const bad of [Number.NaN, -1, Infinity, undefined]) assert.equal(noteBest(null, 'solo', run(bad as number)).save, null, String(bad));
});

test('다음 목표: 새 기록이면 그것, 아니면 내 최고와 업적 가운데 가까운 쪽', () => {
  const base = { board: 'solo', best: run(760), record: false, counted: true, achievement: null } as const;
  assert.deepEqual(goalOf({ ...base, run: run(680) }), { kind: 'next', text: '🎯 내 최고 12:40 까지 1분 20초 남았어요' });
  assert.deepEqual(goalOf({ ...base, run: run(842), record: true }), { kind: 'record', text: '🏆 New high score! 12:40 → 14:02' });
  assert.match(goalOf({ ...base, run: run(1800, 5200), best: run(1800, 5000), record: true })!.text, /5,000 → 5,200마리/);
  assert.match(goalOf({ ...base, run: run(1800, 4800), best: run(1800, 5000) })!.text, /5,000마리까지 200마리 남았어요/);
  // 최고가 30분을 넘긴 기록이어도 30분까지만 남았다고 한다
  assert.match(goalOf({ ...base, run: run(1740), best: run(1820) })!.text, /1분 남았어요/);
  const ach = '지하실까지 2분 24초!';
  assert.equal(goalOf({ ...base, run: run(400), achievement: ach })!.text, `🎯 ${ach}`, '최고가 멀면 업적');
  assert.match(goalOf({ ...base, run: run(700), achievement: ach })!.text, /내 최고/, '최고가 코앞이면 최고');
  // 견줄 것이 없는 판
  assert.match(goalOf({ ...base, run: run(200), best: null, record: true })!.text, /첫 기록 03:20/);
  assert.match(goalOf({ ...base, run: run(7), best: null, record: true })!.text, /1분만 버텨/);
  assert.equal(goalOf({ ...base, run: run(200), best: null, record: false, counted: false }), null);
  assert.equal(goalOf({ ...base, run: run(200), best: null, counted: false, achievement: ach })!.text, `🎯 ${ach}`);
  assert.doesNotMatch(goalOf({ ...base, run: run(760, 50) })!.text, /0초/);
});

test('시간의 길이를 쉬운 말로', () => {
  assert.deepEqual([0, 45, 60, 80, 1800, 61.9].map(spanText), ['0초', '45초', '1분', '1분 20초', '30분', '1분 1초']);
});
