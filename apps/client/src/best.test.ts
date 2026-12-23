import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ADR_TIMES, FINALE_TIME, STAGE_TIME, TICKET_FIRST } from '@friday-deploy/shared';
import { ACHIEVEMENT_IDS, emptyProgress, nextGoal, type AchievementId } from './achievements';
import { bestLine, compareBest, goalsOf, milestone, noteBest, spanText, type Best, type GoalFacts } from './best';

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

test('첫 화면의 내 최고: 그 스테이지의 혼자 하기 기록만. 없거나 망가졌거나 1분도 못 버텼으면 보이지 않는다 (1.2.0)', () => {
  const raw = JSON.stringify({ v: 1, 'solo-office': run(754.9, 1234), 'coop-basement': run(900, 3000) });
  assert.equal(bestLine(raw, 'office'), '내 최고 12:34 · 1,234마리');
  assert.equal(bestLine(raw, 'basement'), null, '함께 하기의 기록은 혼자 시작하는 사람의 목표가 아니다');
  assert.equal(bestLine(JSON.stringify({ v: 1, 'solo-office': run(180), 'coop-office': run(1800) }), 'office'), '혼자 최고 03:00 · 100마리');
  for (const bad of [null, '', '{', '[]', '{"v":2,"solo-office":{"time":900,"kills":1,"level":1}}', '{"v":1,"solo-office":{"time":"900","kills":1,"level":1}}', JSON.stringify({ v: 1, 'solo-office': run(59) })]) assert.equal(bestLine(bad, 'office'), null, String(bad));
});

/** 결과 화면에 뜨는 줄들 */
const goals = (o: Partial<GoalFacts> & { run: Best }): string[] => goalsOf({ board: 'solo', best: run(760), record: false, counted: true, near: null, done: new Set(), won: false, ...o }).map((g) => g.text);
const done = (...ids: AchievementId[]): Set<AchievementId> => new Set(ids);

test('다음 목표: 새 기록이 아니면 내 최고와 업적 가운데 가까운 것 하나', () => {
  assert.deepEqual(goalsOf({ board: 'solo', best: run(760), record: false, counted: true, near: null, done: new Set(), won: false, run: run(680) }), [{ kind: 'next', text: '🎯 내 최고 12:40 까지 1분 20초 남았어요' }]);
  assert.deepEqual(goals({ run: run(1800, 4800), best: run(1800, 5000), won: true }), ['🎯 내 최고 5,000마리까지 200마리 남았어요']);
  // 최고가 30분을 넘긴 기록이어도 30분까지만 남았다고 한다
  assert.match(goals({ run: run(1740), best: run(1820) })[0]!, /1분 남았어요/);
  const near = { text: '지하실까지 2분 24초!', far: 0.16 };
  assert.deepEqual(goals({ run: run(400), near }), [`🎯 ${near.text}`], '최고가 멀면 업적');
  assert.match(goals({ run: run(700), near })[0]!, /내 최고/, '최고가 코앞이면 최고');
  // 도중에 합류한 판은 업적만
  assert.deepEqual(goals({ run: run(200), best: null, counted: false }), []);
  assert.deepEqual(goals({ run: run(200), best: null, counted: false, near }), [`🎯 ${near.text}`]);
  for (const time of [760, 759.6]) assert.doesNotMatch(goals({ run: run(time, 50) })[0]!, / 0초/);
});

test('새 기록: 무엇이 나아졌는지 적는다. 앞뒤가 같은 수를 적지 않는다', () => {
  const record = (best: Best, now: Best): string => goals({ best, run: now, record: true })[0]!;
  assert.equal(record(run(760), run(842)), '🏆 New high score! 12:40 → 14:02');
  assert.equal(record(run(1800, 5000), run(1800, 5200)), '🏆 New high score! 5,000 → 5,200마리');
  assert.equal(record(run(754, 300), run(754, 301)), '🏆 New high score! 300 → 301마리', '같은 초에 처치 수로 이겼다');
  assert.equal(record(run(754, 300, 20), run(754, 300, 21)), '🏆 New high score! 12:34');
  assert.equal(record(run(1800, 5000), run(1802, 5000)), '🏆 New high score! 5,000마리');
  assert.equal(record(run(1700, 5000), run(1800, 4000)), '🏆 New high score! 28:20 → 30:00');
});

test('첫 기록과 새 기록: 바로 다음에 올 것을 한 줄 더 적는다. 때는 규칙의 상수와 같다 (1.2.0)', () => {
  const first = (time: number, o: Partial<GoalFacts> = {}): string[] => goals({ run: run(time), best: null, record: true, ...o });
  assert.deepEqual(first(172), ['🏁 금요일 사무실 첫 기록 02:52', '🎯 5분에 두 번째 결정! 2분 8초만 더']);
  assert.deepEqual(first(7), ['🎯 다음 판은 1분만 버텨 봐요']);
  assert.deepEqual(goals({ run: run(842), record: true, done: done('first_evo') }), ['🏆 New high score! 12:40 → 14:02', '🎯 20분에 마지막 결정! 5분 58초만 더']);
  // 이정표마다 바로 앞에서 끝난 판
  const seen = [...ADR_TIMES, TICKET_FIRST, FINALE_TIME, STAGE_TIME].sort((a, b) => a - b).map((at) => first(at - 1)[1]!);
  assert.deepEqual(seen, [
    '🎯 2분에 특별한 규칙을 골라요! 1초만 더',
    '🎯 2분 30초에 보물상자 임무! 1초만 더',
    '🎯 5분에 두 번째 결정! 1초만 더',
    '🎯 12분에 세 번째 결정! 1초만 더',
    '🎯 20분에 마지막 결정! 1초만 더',
    '🎯 28분에 마지막 보스! 1초만 더',
    '🎯 30분이면 퇴근! 1초만 더',
  ]);
  // 지하실 판에서는 지하실에 맞는 말로
  assert.equal(milestone('basement', 1750, done())!.text, '30분이면 지하실에서도 퇴근! 50초만 더');
  assert.equal(milestone('office', 1800, done()), null);
  // 업적이 더 가까우면 업적, 이정표가 더 가까우면 이정표
  assert.equal(first(172, { near: { text: '버그 사냥꾼까지 버그 40마리!', far: 0.08 } })[1], '🎯 버그 사냥꾼까지 버그 40마리!');
  assert.match(first(290, { near: { text: '버그 사냥꾼까지 버그 40마리!', far: 0.08 } })[1]!, /두 번째 결정/);
  // 12분을 넘긴 사무실의 첫 기록은 언제나 지하실이 열리는 업적이 더 가깝다 (이정표에 15분이 없어도 된다)
  for (let time = 720; time < 900; time++) {
    const near = nextGoal(emptyProgress(), { stage: 'office', coop: false, char: 'junior', time, kills: 0, level: 1, up: {}, overtimePay: 0, ended: true, watched: false });
    assert.match(first(time, { near })[1]!, /^🎯 레거시 지하실까지 /, String(time));
  }
  // 다음 결정이 한참 남은 자리에서는 아직 못 본 진화가 먼저
  assert.equal(first(330)[1], '🎯 다음엔 무기를 진화시켜 봐요!');
  assert.match(first(330, { done: done('first_evo') })[1]!, /세 번째 결정! 6분 30초만 더/);
  assert.match(first(600)[1]!, /세 번째 결정/);
});

test('30분을 채운 판: 못 이긴 전면 장애 → 다른 스테이지의 퇴근 → 처치 수 (1.2.0)', () => {
  const clear = (o: Partial<GoalFacts>): string => goals({ run: run(1800, 19107), best: null, record: true, ...o }).at(-1)!;
  assert.equal(clear({ won: true, done: done('office_30', 'outage_down') }), '🎯 이제 레거시 지하실에서도 퇴근해 봐요');
  assert.equal(clear({ won: true, board: 'solo-basement', done: done('basement_30', 'outage_down') }), '🎯 이제 금요일 사무실에서도 퇴근해 봐요');
  assert.equal(clear({ run: run(1808, 19107), done: done('office_30') }), '🎯 다음엔 전면 장애를 이기고 퇴근해요');
  assert.equal(clear({ won: true, done: new Set(ACHIEVEMENT_IDS) }), '🎯 이제 처치 수로 겨뤄요! 다음은 20,000마리');
  // 기록을 못 넘긴 판도 아직 가 보지 않은 스테이지가 먼저. 최고가 코앞이면 최고
  const again = (kills: number): string[] => goals({ run: run(1800, kills), best: run(1800, 5000), won: true, done: done('office_30', 'outage_down') });
  assert.deepEqual(again(3000), ['🎯 이제 레거시 지하실에서도 퇴근해 봐요']);
  assert.match(again(4900)[0]!, /내 최고 5,000마리까지 100마리/);
});

test('시간의 길이를 쉬운 말로', () => {
  assert.deepEqual([0, 45, 60, 80, 1800, 61.9].map(spanText), ['0초', '45초', '1분', '1분 20초', '30분', '1분 1초']);
});
