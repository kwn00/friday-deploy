import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEADERBOARD_MIN_SECONDS, LEADERBOARD_SIZE, STAGE_TIME } from '@friday-deploy/shared';
import { Leaderboard, MemoryStore, compareRuns, emptyStats, type LeaderboardStore, type RunRecord, type RunReport } from './leaderboard';

/** 아이템 통계를 쓰지 않는 가짜 저장소에 붙이는 빈 구현 */
const noStats = { seasons: async () => [], loadStats: async () => ({}), addStats: async () => {} };

let seq = 0;
const run = (over: Partial<RunReport> = {}): RunReport => ({
  // 이름은 판마다 다르게: 순위표는 같은 이름의 가장 좋은 기록 하나만 보여준다 (같은 이름을 쓰는 테스트는 따로 적는다)
  id: `r${++seq}`, board: 'solo', names: [`dev${seq}`], time: 120, kills: 10, level: 3, pausedSeconds: 0, endedAt: 1_700_000_000_000 + seq, ...over,
});
const tick = (): Promise<void> => new Promise((r) => setImmediate(r));

test('순위: 오래 버틴 순, 같으면 많이 잡은 순, 그다음 레벨, 그다음 먼저 세운 기록', () => {
  const lb = new Leaderboard(new MemoryStore());
  assert.equal(lb.record(run({ names: ['b'], time: 300, kills: 5 })), 1);
  assert.equal(lb.record(run({ names: ['a'], time: 600, kills: 1 })), 1);
  assert.equal(lb.record(run({ names: ['c'], time: 300, kills: 9 })), 2);
  assert.equal(lb.record(run({ names: ['d'], time: 300, kills: 9, level: 9 })), 2);
  assert.equal(lb.record(run({ names: ['e'], time: 300, kills: 9, level: 9 })), 3, '완전히 같으면 먼저 세운 기록이 위');
  assert.deepEqual(lb.top('solo').map((e) => e.names[0]), ['a', 'd', 'e', 'c', 'b']);
  assert.deepEqual(lb.top('solo').map((e) => e.rank), [1, 2, 3, 4, 5]);
  assert.deepEqual(lb.top('coop'), [], '순위표는 종류별로 따로');
});

test('순위 (0.5.0): 30분을 버틴(클리어한) 판이 위, 클리어한 판끼리는 많이 잡은 순', () => {
  const lb = new Leaderboard(new MemoryStore());
  lb.record(run({ names: ['long'], time: STAGE_TIME + 14, kills: 3000 }));
  lb.record(run({ names: ['many'], time: STAGE_TIME + 2, kills: 5000 }));
  lb.record(run({ names: ['just'], time: STAGE_TIME, kills: 100 }));
  lb.record(run({ names: ['almost'], time: STAGE_TIME - 1, kills: 9000 }));
  lb.record(run({ names: ['short'], time: 600, kills: 9999 }));
  lb.record(run({ names: ['short2'], time: 600, kills: 10 }));
  assert.deepEqual(lb.top('solo').map((e) => e.names[0]), ['many', 'long', 'just', 'almost', 'short', 'short2']);
  // 클리어한 판끼리 처치 수가 같으면 오래 버틴 순
  assert.equal(lb.record(run({ names: ['tie'], time: STAGE_TIME + 20, kills: 5000 })), 1);
});

test('순위표에는 같은 이름의 가장 좋은 기록 하나만 (나머지도 기록은 남는다)', async () => {
  const store = new MemoryStore();
  const lb = new Leaderboard(store);
  await lb.init();
  assert.equal(lb.record(run({ names: ['kim'], time: 300 })), 1);
  assert.equal(lb.record(run({ names: ['lee'], time: 200 })), 2);
  assert.equal(lb.record(run({ names: ['kim'], time: 250 })), 'notBest', '더 좋은 내 기록이 이미 있다');
  assert.equal(lb.record(run({ names: ['lee'], time: 400 })), 1, '내 기록을 넘으면 그 자리로');
  assert.deepEqual(lb.top('solo').map((e) => [e.rank, e.names[0], e.time]), [[1, 'lee', 400], [2, 'kim', 300]]);
  // 순위가 내 아래 기록 때문에 밀리지 않는다: 위에 있는 다른 사람 수로 센다
  assert.equal(lb.record(run({ names: ['park'], time: 280 })), 3);
  // 함께 하기는 같은 사람들(순서 상관없이)이 한 줄
  assert.equal(lb.record(run({ board: 'coop', names: ['a', 'b'], killsBy: [5, 1], time: 300 })), 1);
  assert.equal(lb.record(run({ board: 'coop', names: ['b', 'a'], killsBy: [9, 1], time: 200 })), 'notBest');
  assert.equal(lb.record(run({ board: 'coop', names: ['a', 'c'], time: 100 })), 2, '한 사람만 같으면 다른 팀');
  assert.equal(lb.top('coop').length, 2);
  // 저장소에는 모든 기록이 남는다 (지우지 않는다). 다시 불러와도 같은 순위표
  await tick();
  assert.equal(lb.unsaved, 0);
  const again = new Leaderboard(store);
  await again.init();
  assert.deepEqual(again.top('solo'), lb.top('solo'));
  assert.deepEqual(again.top('coop'), lb.top('coop'));
  assert.equal((await store.load('solo', lb.season, 100)).length, 3, '불러올 때도 사람마다 하나');
});

test('같은 이름이 아무리 많이 쌓여도 순위표는 다른 사람들로 채워진다', () => {
  const lb = new Leaderboard(new MemoryStore());
  for (let i = 0; i < 30; i++) lb.record(run({ names: [`p${i}`], time: 100 + i }));
  for (let i = 0; i < 30; i++) lb.record(run({ names: ['grinder'], time: 1000 + i }));
  const top = lb.top('solo');
  assert.equal(top.length, 31);
  assert.deepEqual(top.slice(0, 2).map((e) => [e.rank, e.names[0], e.time]), [[1, 'grinder', 1029], [2, 'p29', 129]]);
});

test('기록하지 않는 것: 너무 짧은 판, 같은 판의 중복, 이름 없는 기록, 알 수 없는 순위표', () => {
  const lb = new Leaderboard(new MemoryStore());
  assert.equal(lb.record(run({ time: LEADERBOARD_MIN_SECONDS - 1 })), null);
  const once = run({ time: 200 });
  assert.equal(lb.record(once), 1);
  assert.equal(lb.record(once), null, '같은 id 는 한 번만');
  assert.equal(lb.record(run({ names: [] })), null);
  assert.equal(lb.record(run({ board: 'hacked' as 'solo' })), null);
  assert.equal(lb.top('solo').length, 1);
});

test('값을 정리해서 넣는다: 이름 정제, 숫자 범위', () => {
  const lb = new Leaderboard(new MemoryStore());
  lb.record(run({ names: ['<img src=x onerror=alert(1)>', '   '], time: 99.9, kills: -5, level: Number.NaN, endedAt: 12.7 }));
  const e = lb.top('solo')[0]!;
  assert.deepEqual(e.names, ['img srcx one', 'anonymous']);
  assert.deepEqual([e.time, e.kills, e.level, e.at], [99, 0, 1, 12]);
  lb.record(run({ time: 1e12, kills: 1e12 }));
  assert.equal(lb.top('solo')[0]!.time, 24 * 3600);
});

test('순위표는 상위 N 개만 보여주고, 밖으로 밀린 기록은 순위가 없다', () => {
  const lb = new Leaderboard(new MemoryStore());
  for (let i = 0; i < LEADERBOARD_SIZE; i++) assert.equal(lb.record(run({ time: 1000 + i })), 1);
  assert.equal(lb.top('solo').length, LEADERBOARD_SIZE);
  assert.equal(lb.record(run({ time: 900 })), null, '순위표 밖');
  assert.equal(lb.record(run({ time: 1000 })), null, '꼴찌와 동점이면 먼저 세운 기록이 자리를 지킨다');
  assert.equal(lb.record(run({ time: 1001 })), LEADERBOARD_SIZE, '동점인 기록 바로 아래, 마지막 자리로 들어간다');
  assert.equal(lb.top('solo').length, LEADERBOARD_SIZE);
  assert.equal(lb.top('solo').at(-1)!.time, 1001);
  // 아주 많이 넣어도 메모리의 목록은 일정 크기를 넘지 않고, 순위표는 계속 정렬돼 있다
  for (let i = 0; i < 2000; i++) lb.record(run({ time: 31 + ((i * 7919) % 5000), kills: i % 13 }));
  const top = lb.top('solo');
  assert.equal(top.length, LEADERBOARD_SIZE);
  for (let i = 1; i < top.length; i++) assert.ok(top[i - 1]!.time >= top[i]!.time);
});

test('저장소: 기록은 뒤에서 저장되고, 다시 시작하면 불러온다', async () => {
  const store = new MemoryStore();
  const a = new Leaderboard(store);
  await a.init();
  a.record(run({ names: ['x'], time: 500 }));
  a.record(run({ names: ['y'], time: 700, board: 'coop' }));
  await tick();
  assert.equal(a.unsaved, 0);
  const b = new Leaderboard(store);
  await b.init();
  assert.deepEqual(b.top('solo').map((e) => [e.names[0], e.time]), [['x', 500]]);
  assert.deepEqual(b.top('coop').map((e) => [e.names[0], e.time]), [['y', 700]]);
  // 시즌이 바뀌면 이전 기록은 보이지 않는다
  const next = new Leaderboard(store, a.season + 1);
  await next.init();
  assert.deepEqual(next.top('solo'), []);
});

test('저장소가 실패해도 예외가 새지 않고, 순위는 계속 계산되며, 나중에 다시 저장한다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const errors = t.mock.method(console, 'error', () => {});
  const saved: RunRecord[] = [];
  let down = true;
  const flaky: LeaderboardStore = {
    ...noStats,
    persistent: true,
    load: async () => { if (down) throw new Error('db down'); return []; },
    save: async (r) => { if (down) throw new Error('db down'); saved.push(r); },
    close: async () => {},
  };
  const lb = new Leaderboard(flaky);
  await assert.doesNotReject(lb.init());
  assert.equal(lb.ready, false);
  assert.doesNotThrow(() => lb.record(run({ time: 400 })));
  // 저장된 기록을 아직 못 불러왔으면 순위를 말하지 않는다 (지금 메모리에는 이번 실행의 기록뿐이라 순위가 부풀려진다)
  assert.equal(lb.record(run({ time: 300 })), 'pending');
  assert.deepEqual(lb.top('solo').map((e) => e.time), [400, 300], '그래도 기록은 받아 둔다');
  await tick();
  assert.equal(lb.unsaved, 2);
  down = false;
  t.mock.timers.tick(1000);
  await tick();
  await tick();
  assert.equal(lb.unsaved, 0);
  assert.deepEqual(saved.map((r) => r.time), [400, 300], '순서대로 저장');
  assert.ok(errors.mock.callCount() >= 2);
  // 불러오기는 3초 뒤에 다시 시도하고, 성공하면 그때부터 순위를 알려준다
  assert.equal(lb.ready, false);
  t.mock.timers.tick(2000);
  await tick();
  await tick();
  assert.equal(lb.ready, true);
  assert.equal(lb.record(run({ time: 350 })), 2);
});

test('불러오기 전에 받은 기록은 불러온 기록과 합쳐지고, 순위는 합친 뒤의 것이다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(console, 'error', () => {});
  let down = true;
  const old: RunRecord[] = [500, 450, 420].map((time, i) => ({ id: `old${i}`, board: 'solo', season: 1, names: [`old${i}`], time, kills: 1, level: 1, pausedSeconds: 0, endedAt: 1000 + i }));
  const store: LeaderboardStore = {
    ...noStats,
    persistent: true,
    load: async (board) => { if (down) throw new Error('db asleep'); return board === 'solo' ? old : []; },
    save: async () => {},
    close: async () => {},
  };
  const lb = new Leaderboard(store, 1);
  await lb.init();
  assert.equal(lb.record(run({ names: ['new'], time: 430 })), 'pending', '메모리에는 이 기록뿐이지만 1위라고 말하지 않는다');
  down = false;
  t.mock.timers.tick(3000);
  await tick();
  await tick();
  assert.equal(lb.ready, true);
  assert.deepEqual(lb.top('solo').map((e) => [e.rank, e.names[0], e.time]), [[1, 'old0', 500], [2, 'old1', 450], [3, 'new', 430], [4, 'old2', 420]]);
});

test('메모리 저장소는 불러올 것이 없으므로 init 을 기다리지 않아도 순위를 알려준다', () => {
  const lb = new Leaderboard(new MemoryStore());
  assert.equal(lb.ready, true);
  assert.equal(lb.record(run({ time: 100 })), 1);
});

test('DB 가 잠깐 안 되는 동안 판이 여러 번 끝나도 기록을 버리지 않는다 (새 기록이 재시도 횟수를 써 버리지 않는다)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(console, 'error', () => {});
  const saved: string[] = [];
  let calls = 0;
  let down = true;
  const store: LeaderboardStore = {
    ...noStats,
    persistent: true,
    load: async () => [],
    save: async (r) => { calls++; if (down) throw new Error('db down'); saved.push(r.names[0]!); },
    close: async () => {},
  };
  const lb = new Leaderboard(store);
  await lb.init();
  for (let i = 0; i < 8; i++) {
    lb.record(run({ names: [`p${i}`], time: 100 + i }));
    await tick();
    await tick();
  }
  assert.equal(calls, 1, '쉬는 동안에는 저장소를 다시 두드리지 않는다');
  assert.equal(lb.unsaved, 8);
  down = false;
  t.mock.timers.tick(1000);
  await tick();
  await tick();
  assert.deepEqual(saved, ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'], '하나도 빠지지 않고 순서대로');
  assert.equal(lb.unsaved, 0);
  // 다시 정상이면 새 기록은 바로 저장한다
  lb.record(run({ names: ['after'], time: 90 }));
  await tick();
  assert.equal(saved.at(-1), 'after');
});

test('compareRuns 는 완전한 순서를 준다 (정렬이 흔들리지 않는다)', () => {
  const base: RunRecord = { id: 'a', board: 'solo', season: 1, names: ['n'], time: 100, kills: 1, level: 1, pausedSeconds: 0, endedAt: 5 };
  assert.equal(compareRuns(base, { ...base }), 0);
  assert.ok(compareRuns(base, { ...base, id: 'b' }) < 0);
  assert.ok(compareRuns({ ...base, id: 'b' }, base) > 0);
  assert.ok(compareRuns({ ...base, time: 101 }, base) < 0);
});

test('close: 저장이 진행 중이어도 밀린 기록을 전부 쓴 뒤에 저장소를 닫는다', async () => {
  const saved: string[] = [];
  let closedAt = -1;
  const slow: LeaderboardStore = {
    ...noStats,
    persistent: true,
    load: async () => [],
    save: async (r) => {
      await new Promise((res) => setTimeout(res, 5));
      if (closedAt >= 0) throw new Error('store closed');
      saved.push(r.id);
    },
    close: async () => {
      closedAt = saved.length;
    },
  };
  const lb = new Leaderboard(slow);
  for (let i = 0; i < 25; i++) lb.record(run({ time: 100 + i }));
  assert.ok(lb.unsaved > 0, '아직 저장 중');
  await lb.close();
  assert.equal(saved.length, 25, '전부 저장됨');
  assert.equal(closedAt, 25, '저장이 끝난 뒤에 닫았다');
  assert.equal(lb.unsaved, 0);
});

test('close: DB 가 죽어 있으면 정해진 시간 안에 포기하고 끝난다 (종료가 매달리지 않는다)', async (t) => {
  const errors = t.mock.method(console, 'error', () => {});
  const dead: LeaderboardStore = { ...noStats, persistent: true, load: async () => [], save: async () => { throw new Error('db down'); }, close: async () => {} };
  const lb = new Leaderboard(dead);
  lb.record(run({ time: 100 }));
  const t0 = Date.now();
  await lb.close(400);
  assert.ok(Date.now() - t0 < 1500, `${Date.now() - t0}ms`);
  assert.ok(errors.mock.callCount() >= 1);
});

test('함께 한 판: 이름은 기여도(개인 처치 수)가 큰 사람부터 적고, 기여도를 함께 돌려준다', () => {
  const lb = new Leaderboard(new MemoryStore());
  lb.record(run({ board: 'coop', names: ['host', 'mate', 'third'], killsBy: [12, 30, 12], kills: 54, time: 200 }));
  const [entry] = lb.top('coop');
  assert.deepEqual(entry!.names, ['mate', 'host', 'third'], '많이 잡은 사람부터, 같으면 들어온 순서');
  assert.deepEqual(entry!.killsBy, [30, 12, 12]);
  assert.equal(entry!.kills, 54);

  // 값은 서버 쪽에서도 다듬는다: 음수·소수·숫자가 아닌 값
  lb.record(run({ board: 'coop', names: ['a', 'b'], killsBy: [-5, Number.NaN] as number[], time: 190 }));
  assert.deepEqual(lb.top('coop')[1]!.killsBy, [0, 0]);
  lb.record(run({ board: 'coop', names: ['c', 'd'], killsBy: [2.9, 7.2], time: 180 }));
  assert.deepEqual([lb.top('coop')[2]!.names, lb.top('coop')[2]!.killsBy], [['d', 'c'], [7, 2]]);

  // 개수가 이름과 맞지 않거나 없으면 기여도 없이 넘겨받은 순서 그대로 (예전 방식의 기록)
  lb.record(run({ board: 'coop', names: ['x', 'y'], killsBy: [9], time: 170 }));
  lb.record(run({ board: 'coop', names: ['p', 'q'], time: 160 }));
  for (const e of lb.top('coop').slice(3)) assert.equal(e.killsBy, undefined);
  assert.deepEqual(lb.top('coop').slice(3).map((e) => e.names), [['x', 'y'], ['p', 'q']]);

  // 혼자 한 판에도 값은 남는다 (화면에서는 보여주지 않는다)
  lb.record(run({ names: ['solo'], killsBy: [41], kills: 41, time: 150 }));
  assert.deepEqual(lb.top('solo')[0]!.killsBy, [41]);
});

test('아이템: 사람별 무기·패시브가 이름과 함께 정렬되고, 서버가 다시 걸러 낸다. 없는 기록은 없는 대로', () => {
  const lb = new Leaderboard(new MemoryStore());
  lb.record(
    run({
      board: 'coop',
      names: ['host', 'mate'],
      killsBy: [3, 9],
      itemsBy: [
        [{ id: 'console_log', level: 2 }],
        [{ id: 'coffee', level: 1 }, { id: 'rubber_duck', level: 4 }, { id: 'hack' as never, level: 1 }],
      ],
      time: 200,
    }),
  );
  const [entry] = lb.top('coop');
  assert.deepEqual(entry!.names, ['mate', 'host']);
  assert.deepEqual(entry!.itemsBy, [
    [{ id: 'rubber_duck', level: 4 }, { id: 'coffee', level: 1 }],
    [{ id: 'console_log', level: 2 }],
  ], '기여도 순으로 바뀌어도 아이템은 제 주인을 따라간다. 모르는 id 는 버린다');

  // 개수가 이름과 맞지 않거나 없으면 남기지 않는다 (이 값을 남기기 전의 기록)
  lb.record(run({ board: 'coop', names: ['x', 'y'], itemsBy: [[{ id: 'coffee', level: 1 }]], time: 190 }));
  lb.record(run({ names: ['old'], time: 150 }));
  assert.equal(lb.top('coop')[1]!.itemsBy, undefined);
  assert.equal(lb.top('solo')[0]!.itemsBy, undefined);

  // 목록이 배열이 아니면 그 사람은 빈 목록
  lb.record(run({ names: ['solo'], itemsBy: ['bad' as never], time: 160 }));
  assert.deepEqual(lb.top('solo')[0]!.itemsBy, [[]]);
});

test('시작 무기: 사람별 시작 무기가 이름과 함께 정렬되어 남는다. 모양이 맞지 않으면 시작 무기만 빼고 기록은 그대로', async () => {
  const store = new MemoryStore();
  const lb = new Leaderboard(store);
  lb.record(run({ board: 'coop', names: ['host', 'mate'], killsBy: [3, 9], startsBy: ['firewall', 'rollback'], time: 200 }));
  const [entry] = lb.top('coop');
  assert.deepEqual([entry!.names, entry!.startsBy], [['mate', 'host'], ['rollback', 'firewall']], '기여도 순으로 바뀌어도 시작 무기는 제 주인을 따라간다');
  assert.deepEqual((await store.load('coop', lb.season, 5))[0]!.startsBy, ['rollback', 'firewall'], '저장소에 넘기는 기록에도');
  // 지금 후보가 아니어도 진화하지 않은 무기면 남긴다 (나중에 후보가 바뀌어도 기록을 읽을 수 있게 같은 규칙)
  lb.record(run({ names: ['old_starter'], startsBy: ['hotfix'], time: 300 }));
  assert.deepEqual(lb.top('solo')[0]!.startsBy, ['hotfix']);
  // 사람 수와 다르거나, 진화한 무기·패시브·모르는 값이 섞이면 시작 무기만 남기지 않는다 (기록은 남는다)
  for (const [i, startsBy] of ([['console_log', 'rollback'], ['debugger'], ['git_reset'], ['agi'], ['coffee'], ['nope'], [3], 'x'] as unknown as RunReport['startsBy'][]).entries()) {
    assert.notEqual(lb.record(run({ names: [`bad${i}`], startsBy, time: 250 - i })), null, `기록은 남는다: ${JSON.stringify(startsBy)}`);
  }
  for (const e of lb.top('solo').filter((x) => x.names[0]!.startsWith('bad'))) assert.equal(e.startsBy, undefined, e.names[0]);
  // 이 값을 남기기 전(0.4.0 전)의 기록: 없는 대로
  lb.record(run({ names: ['before'], time: 100 }));
  assert.ok(!('startsBy' in lb.top('solo').find((e) => e.names[0] === 'before')!), 'JSON 에도 키가 없다');
});

test('캐릭터(0.9.0): 사람별 캐릭터가 이름과 함께 정렬되어 남는다. 모양이 맞지 않으면 캐릭터만 빼고 기록은 그대로', async () => {
  const store = new MemoryStore();
  const lb = new Leaderboard(store);
  lb.record(run({ board: 'coop', names: ['host', 'mate'], killsBy: [3, 9], charsBy: ['senior', 'devops'], time: 200 }));
  const [entry] = lb.top('coop');
  assert.deepEqual([entry!.names, entry!.charsBy], [['mate', 'host'], ['devops', 'senior']], '기여도 순으로 바뀌어도 캐릭터는 제 주인을 따라간다');
  assert.deepEqual((await store.load('coop', lb.season, 5))[0]!.charsBy, ['devops', 'senior'], '저장소에 넘기는 기록에도');
  // 사람 수와 다르거나 모르는 값이 섞이면 캐릭터만 남기지 않는다 (기록은 남는다)
  for (const [i, charsBy] of ([['junior', 'senior'], ['ceo'], [0], 'junior'] as unknown as RunReport['charsBy'][]).entries()) {
    assert.notEqual(lb.record(run({ names: [`bad${i}`], charsBy, time: 250 - i })), null, `기록은 남는다: ${JSON.stringify(charsBy)}`);
  }
  for (const e of lb.top('solo').filter((x) => x.names[0]!.startsWith('bad'))) assert.equal(e.charsBy, undefined, e.names[0]);
  // 0.9.0 전의 기록: 없는 대로 (화면은 신입으로 보인다)
  lb.record(run({ names: ['before'], time: 100 }));
  assert.ok(!('charsBy' in lb.top('solo').find((e) => e.names[0] === 'before')!), 'JSON 에도 키가 없다');
});

test('결정과 🚨(1.2.0): 사람별 결정이 이름과 함께 정렬되어 남고, 이긴 판에만 sev1 이 붙는다. 순위는 바꾸지 않는다', async () => {
  const store = new MemoryStore();
  const lb = new Leaderboard(store);
  lb.record(run({ board: 'coop', names: ['host', 'mate'], killsBy: [3, 9], adrsBy: [['yolo', 'gc'], []], time: 200 }));
  const [entry] = lb.top('coop');
  assert.deepEqual([entry!.names, entry!.adrsBy], [['mate', 'host'], [[], ['yolo', 'gc']]]);
  assert.deepEqual((await store.load('coop', lb.season, 5))[0]!.adrsBy, [[], ['yolo', 'gc']], '저장소에 넘기는 기록에도');
  assert.ok(!('sev1' in entry!));
  // 모르는 것·겹친 것은 그것만 빼고, 사람 수와 다르거나 배열이 아니면 결정만 남기지 않는다 (기록은 남는다)
  lb.record(run({ names: ['mixed'], adrsBy: [['gc', 'nope', 'gc', 3, 'tdd']] as never, time: 190 }));
  assert.deepEqual(lb.top('solo')[0]!.adrsBy, [['gc', 'tdd']]);
  for (const [i, adrsBy] of ([[['gc'], ['tdd']], 'gc', {}] as unknown as RunReport['adrsBy'][]).entries()) {
    assert.notEqual(lb.record(run({ names: [`bad${i}`], adrsBy, time: 180 - i })), null);
    assert.equal(lb.top('solo').find((e) => e.names[0] === `bad${i}`)!.adrsBy, undefined);
  }
  // 이긴 판과 못 이긴 판이 같은 30분이면 처치 수로만 가른다
  lb.record(run({ names: ['won'], sev1: true, time: STAGE_TIME, kills: 100 }));
  lb.record(run({ names: ['monday'], time: STAGE_TIME + 9, kills: 101 }));
  lb.record(run({ names: ['liar'], sev1: 'yes' as never, time: 170 }));
  assert.deepEqual(lb.top('solo').slice(0, 2).map((e) => [e.names[0], e.sev1]), [['monday', undefined], ['won', true]]);
  assert.ok(!('sev1' in lb.top('solo').find((e) => e.names[0] === 'liar')!));
  // 1.2.0 전의 기록: 없는 대로
  lb.record(run({ names: ['before'], time: 100 }));
  const before = lb.top('solo').find((e) => e.names[0] === 'before')!;
  assert.ok(!('adrsBy' in before) && !('sev1' in before), 'JSON 에도 키가 없다');
});

test('시즌: 지난 시즌 순위표는 저장소에서 읽고, 같은 시즌을 동시에 여러 번 물어도 한 번만 읽는다', async () => {
  const inner = new MemoryStore();
  const old: RunRecord[] = [300, 500, 400].map((time, i) => ({ id: `s3-${i}`, board: 'solo', season: 3, names: [`p${i}`], time, kills: 1, level: 1, pausedSeconds: 0, endedAt: 1000 + i }));
  for (const r of old) await inner.save(r);
  let loads = 0;
  const store: LeaderboardStore = {
    persistent: true,
    load: async (...a) => (a[1] !== 0 && loads++, inner.load(...a)),
    save: (r) => inner.save(r),
    seasons: () => inner.seasons(),
    loadStats: (s) => inner.loadStats(s),
    addStats: (s, v, d, b) => inner.addStats(s, v, d, b),
    close: async () => {},
  };
  const lb = new Leaderboard(store, 0);
  await lb.init();
  lb.record(run({ time: 90 }));
  assert.deepEqual(lb.top('solo').map((e) => e.time), [90], '지금 시즌(0)에는 지난 시즌 기록이 섞이지 않는다');
  const [a, b] = await Promise.all([lb.view('solo', 3), lb.view('solo', 3)]);
  assert.deepEqual(a.map((e) => [e.rank, e.time]), [[1, 500], [2, 400], [3, 300]]);
  assert.deepEqual(b, a);
  assert.equal(loads, 1, '동시에 물어도 저장소는 한 번 읽는다');
  await lb.view('solo', 3);
  assert.equal(loads, 1, '잠시 들고 있다');
  assert.deepEqual(await lb.view('solo', 0), lb.top('solo'), '지금 시즌은 메모리의 순위표');
});

test('시즌: 시즌 목록은 저장소의 시즌과 지금 시즌을 합친 것이다', async () => {
  const inner = new MemoryStore();
  await inner.save({ id: 'x', board: 'coop', season: 2, names: ['x'], time: 40, kills: 1, level: 1, pausedSeconds: 0, endedAt: 1 });
  await inner.addStats(5, '0.2.2', { runs: 1, since: 1, upgrades: {} }, 'b1');
  const lb = new Leaderboard(inner, 0);
  assert.deepEqual(await lb.seasons(), [0, 2, 5]);
  assert.deepEqual(lb.knownSeasons(), [0, 2, 5]);
});

test('시즌: 지금 시즌 순위표는 시즌 목록을 기다리지 않는다. 목록은 한 번에 하나만 읽고, 실패하면 30초 동안 다시 묻지 않는다', async (t) => {
  t.mock.method(console, 'error', () => {});
  let calls = 0;
  let release: (v: number[]) => void = () => {};
  let fail = false;
  const store: LeaderboardStore = {
    ...noStats,
    persistent: true,
    load: async () => [],
    save: async () => {},
    close: async () => {},
    seasons: () => {
      calls++;
      if (fail) return Promise.reject(new Error('db down'));
      return new Promise((r) => (release = r));
    },
  };
  const lb = new Leaderboard(store, 0);
  // DB 가 답하지 않는 동안에도 지금 시즌의 목록은 바로 나온다 (모르면 지금 시즌만)
  assert.deepEqual(lb.knownSeasons(), [0]);
  assert.deepEqual(lb.knownSeasons(), [0]);
  const waiting = [lb.seasons(), lb.seasons()];
  assert.equal(calls, 1, '읽는 중이면 그것을 함께 기다린다');
  release([3]);
  assert.deepEqual(await Promise.all(waiting), [[0, 3], [0, 3]]);
  assert.deepEqual(lb.knownSeasons(), [0, 3]);

  // 실패: 한 번도 읽지 못했으면 null (없는 시즌이라고 말하지 않는다), 30초 동안은 다시 묻지 않는다
  fail = true;
  const fresh = new Leaderboard(store, 0);
  calls = 0;
  assert.equal(await fresh.seasons(), null);
  assert.equal(await fresh.seasons(), null);
  assert.deepEqual(fresh.knownSeasons(), [0]);
  assert.equal(calls, 1, '실패한 뒤에는 바로 다시 묻지 않는다');
});

test('시즌: 다시 읽다 실패하면 마지막으로 읽은 목록을 쓴다', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  let fail = false;
  const store: LeaderboardStore = { ...noStats, persistent: true, load: async () => [], save: async () => {}, close: async () => {}, seasons: async () => { if (fail) throw new Error('db down'); return [2]; } };
  const lb = new Leaderboard(store, 0);
  assert.deepEqual(await lb.seasons(), [0, 2]);
  fail = true;
  t.mock.timers.tick(11 * 60_000); // 10분이 지나 다시 읽어야 한다
  assert.deepEqual(await lb.seasons(), [0, 2]);
});

test('시즌: 지난 시즌을 읽다 실패하면 기억하지 않고, 다음 요청이 다시 읽는다', async () => {
  let fail = true;
  let loads = 0;
  const store: LeaderboardStore = { ...noStats, persistent: true, save: async () => {}, close: async () => {}, load: async (_b, season) => { if (season === 0) return []; loads++; if (fail) throw new Error('db down'); return []; } };
  const lb = new Leaderboard(store, 0);
  await assert.rejects(lb.view('solo', 3));
  fail = false;
  assert.deepEqual(await lb.view('solo', 3), []);
  assert.equal(loads, 2);
});

test('스테이지별 순위표 (0.8.0): 스테이지마다 혼자·함께가 따로이고, 예전 이름(solo, coop)은 첫 스테이지의 것으로 그대로 남는다', async () => {
  const store = new MemoryStore();
  const lb = new Leaderboard(store);
  await lb.init();
  // 0.8.0 전에 남은 기록 (첫 스테이지)
  assert.equal(lb.record(run({ board: 'solo', names: ['kim'], time: 300 })), 1);
  assert.equal(lb.record(run({ board: 'coop', names: ['a', 'b'], time: 300 })), 1);
  // 지하실: 같은 이름이라도 다른 순위표라 따로 1위
  assert.equal(lb.record(run({ board: 'solo-basement', names: ['kim'], time: 100 })), 1);
  assert.equal(lb.record(run({ board: 'solo-basement', names: ['kim'], time: 90 })), 'notBest', '지하실 안에서는 이름마다 가장 좋은 기록 하나');
  assert.equal(lb.record(run({ board: 'solo-basement', names: ['lee'], time: 200 })), 1);
  assert.equal(lb.record(run({ board: 'coop-basement', names: ['b', 'a'], time: 50 })), 1);
  assert.equal(lb.record(run({ board: 'coop-basement', names: ['a', 'b'], time: 40 })), 'notBest', '함께 하기는 같은 사람들(순서 상관없이)이 한 줄');
  assert.deepEqual(lb.top('solo').map((e) => [e.names[0], e.time]), [['kim', 300]]);
  assert.deepEqual(lb.top('solo-basement').map((e) => [e.names[0], e.time]), [['lee', 200], ['kim', 100]]);
  assert.deepEqual(lb.top('coop-basement').map((e) => e.time), [50]);
  assert.equal(lb.top('coop').length, 1);
  // 저장소에도 순위표 이름 그대로 남아, 다시 시작하면 각자의 순위표로 불러온다
  await tick();
  const again = new Leaderboard(store);
  await again.init();
  for (const b of ['solo', 'coop', 'solo-basement', 'coop-basement'] as const) assert.deepEqual(again.top(b), lb.top(b), b);
});

/* ───────────── 배포로 두 서버가 겹칠 때 ───────────── */

const row = (id: string, over: Partial<RunRecord> = {}): RunRecord => ({ id, board: 'solo', season: 1, names: [id], time: 100, kills: 1, level: 1, pausedSeconds: 0, endedAt: Date.now(), ...over });
const names = (lb: Leaderboard): string[] => lb.top('solo').map((e) => e.names[0]!);

test('배포: 뜬 뒤에 예전 서버가 저장한 기록을 다시 읽어 합친다. 새 기록이 사라지거나 두 번 보이지 않는다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(console, 'log', () => {});
  const db: RunRecord[] = [row('before', { time: 300 })];
  const asked: [number, number, number][] = [];
  const store: LeaderboardStore = {
    ...noStats,
    persistent: true,
    load: async (board) => db.filter((r) => r.board === board),
    save: async (r) => void db.push(r),
    loadRecent: async (season, since, limit) => { asked.push([season, since, limit]); return [...db]; },
    close: async () => {},
  };
  const lb = new Leaderboard(store, 1);
  const at = Date.now();
  await lb.init();
  // 예전 서버가 끝나면서 저장했다 + 이 서버에서도 한 판이 끝나 저장됐다
  db.push(row('old1', { time: 400 }), row('old2', { board: 'coop', names: ['x', 'y'] }));
  lb.record(run({ id: 'mine', names: ['mine'], time: 350 }));
  await tick();
  assert.deepEqual(names(lb), ['mine', 'before'], '아직은 모른다');
  const rev = lb.revision;
  t.mock.timers.tick(30_000);
  await tick();
  assert.deepEqual(names(lb), ['old1', 'mine', 'before']);
  assert.deepEqual(lb.top('coop').map((e) => e.names), [['x', 'y']]);
  assert.ok(lb.revision > rev, '순위 기록으로 계산해 둔 값도 다시 계산하게');
  const [season, since, limit] = asked[0]!;
  assert.equal(season, 1);
  assert.ok(since <= at - 30 * 60_000 && limit >= 200, '뜨기 전에 끝났지만 늦게 저장된 기록도 본다');
  // 더 늦게 끝난 예전 서버의 기록도 다음 차례에. 몇 번을 읽어도 같은 기록은 한 줄이다
  db.push(row('old3', { time: 500 }));
  for (const ms of [30_000, 30_000, 30_000, 60_000, 120_000]) {
    t.mock.timers.tick(ms);
    await tick();
  }
  assert.deepEqual(names(lb), ['old3', 'old1', 'mine', 'before']);
  // 몇 분이 지나면 더 읽지 않는다 (DB 를 계속 두드리지 않는다)
  const reads = asked.length;
  assert.ok(reads >= 3 && reads <= 8, `${reads}번`);
  t.mock.timers.tick(3_600_000);
  await tick();
  assert.equal(asked.length, reads);
});

test('배포: 다시 읽기에 실패하면 지금 순위표를 그대로 두고 다음 차례에 다시 읽는다. 닫은 뒤에는 읽지 않는다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(console, 'log', () => {});
  const errors = t.mock.method(console, 'error', () => {});
  let down = true;
  let reads = 0;
  const store: LeaderboardStore = {
    ...noStats,
    persistent: true,
    load: async (board) => (board === 'solo' ? [row('a')] : []),
    save: async () => {},
    loadRecent: async () => { reads++; if (down) throw new Error('db down'); return [row('b', { time: 200 })]; },
    close: async () => {},
  };
  const lb = new Leaderboard(store, 1);
  await lb.init();
  t.mock.timers.tick(30_000);
  await tick();
  assert.deepEqual([names(lb), errors.mock.callCount()], [['a'], 1]);
  down = false;
  t.mock.timers.tick(30_000);
  await tick();
  assert.deepEqual(names(lb), ['b', 'a']);
  await lb.close(0);
  t.mock.timers.tick(600_000);
  await tick();
  assert.equal(reads, 2);
});

test('종료: 한꺼번에 끝난 판들은 묶어서 저장한다 (하나씩 하면 DB 를 오가느라 제한 시간을 넘긴다)', async () => {
  const saved: string[] = [];
  let calls = 0;
  const slow: LeaderboardStore = {
    ...noStats,
    persistent: true,
    load: async () => [],
    save: async (r) => { calls++; await new Promise((res) => setTimeout(res, 30)); saved.push(r.id); },
    saveAll: async (rs) => { calls++; await new Promise((res) => setTimeout(res, 30)); saved.push(...rs.map((r) => r.id)); },
    close: async () => {},
  };
  const lb = new Leaderboard(slow);
  const ids = Array.from({ length: 40 }, (_, i) => lb.record(run({ id: `s${i}`, time: 100 + i })) && `s${i}`);
  const t0 = Date.now();
  await lb.flushAll(5000);
  assert.equal(lb.unsaved, 0);
  assert.deepEqual([...saved].sort(), [...ids].sort(), '하나도 빠지지 않고 한 번씩');
  assert.ok(calls <= 3, `저장 ${calls}번`);
  assert.ok(Date.now() - t0 < 600, `${Date.now() - t0}ms`);
});

test('종료: 저장이 실패하면 제한 시간까지 다시 하고, 저장할 수 없는 기록 하나가 나머지를 막지 않는다', async (t) => {
  t.mock.method(console, 'error', () => {});
  const saved: string[] = [];
  const downUntil = Date.now() + 250;
  const put = (rs: readonly RunRecord[]): void => {
    if (Date.now() < downUntil) throw new Error('db waking up');
    if (rs.some((r) => r.id === 'bad')) throw new Error('constraint');
    saved.push(...rs.map((r) => r.id));
  };
  const store: LeaderboardStore = { ...noStats, persistent: true, load: async () => [], save: async (r) => put([r]), saveAll: async (rs) => put(rs), close: async () => {} };
  const lb = new Leaderboard(store);
  for (let i = 0; i < 6; i++) lb.record(run({ id: i === 2 ? 'bad' : `g${i}`, time: 100 + i }));
  const t0 = Date.now();
  await lb.flushAll(4000);
  assert.deepEqual([...saved].sort(), ['g0', 'g1', 'g3', 'g4', 'g5']);
  assert.equal(lb.unsaved, 1, '저장하지 못한 것은 그것 하나');
  assert.ok(Date.now() - t0 < 4500, '제한 시간을 넘기지 않는다');
});
