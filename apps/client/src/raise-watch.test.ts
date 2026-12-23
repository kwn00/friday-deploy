import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT, STAGE_TIME, addPlayer, buildSnapshot, createWorld, raiseNeed, step, type Player, type Snapshot, type World } from '@friday-deploy/shared';
import { RaiseWatch, canRaise, downText, gaugePct, meUpText, spectateLine, upText } from './raise-watch';

/** 서버의 월드에서 실제 스냅샷을 만들어 본다 (적·티켓·아이템은 끈다) */
function world(n: number): { w: World; ps: Player[]; snap: (p: Player) => Snapshot } {
  const w = createWorld(9);
  const ps = Array.from({ length: n }, (_, i) => addPlayer(w, `p${i}`));
  ps.forEach((p, i) => {
    p.xpNext = 1e9;
    p.cd.console_log = 1e9;
    p.x = i * 40;
    p.y = 0;
  });
  w.itemCd = w.magnetCd = w.tickets.next = 1e9;
  return { w, ps, snap: (p) => buildSnapshot(w, p.id)! };
}
const tick = (w: World): void => {
  w.enemies.length = 0;
  step(w, DT);
};
const fell = (p: Player): void => {
  p.alive = false;
  p.hp = 0;
};
const names = (pid: number): string | undefined => ['', '지우', '민지'][pid];

test('살리기 소식: 쓰러짐과 일어남을 사람마다 한 번씩. 곁에 있던 사람만 살린 것으로 센다', () => {
  const { w, ps, snap } = world(3);
  const [a, b, c] = ps as [Player, Player, Player];
  c.x = 2000;
  const eyes = ps.map((p) => ({ p, watch: new RaiseWatch() }));
  const news = () => eyes.map(({ p, watch }) => watch.update(snap(p)));
  assert.deepEqual(news(), [[], [], []], '첫 장은 기억만 한다');
  fell(a);
  assert.deepEqual(news(), [[], [{ type: 'down', pid: a.id }], [{ type: 'down', pid: a.id }]]);
  let up: ReturnType<typeof news> = [];
  for (let i = 0; i < raiseNeed(w) / DT + 1 && !a.alive; i++) {
    tick(w);
    up = news();
    if (!a.alive) assert.deepEqual(up, [[], [], []]);
  }
  assert.deepEqual(up, [[{ type: 'me', by: [b.id] }], [{ type: 'up', pid: a.id, mine: true }], [{ type: 'up', pid: a.id, mine: false }]]);
  assert.deepEqual(news(), [[], [], []]);
  // 다시 붙은 사람에게 이미 쓰러져 있던 동료를 새 소식처럼 알리지 않는다
  fell(a);
  eyes[1]!.watch.reset();
  assert.deepEqual(news()[1], []);
  // 쓰러져 있는 내 옆에서 일어난 동료는 내가 살린 것이 아니다
  fell(b);
  news();
  a.alive = true;
  assert.deepEqual(news()[1], [{ type: 'up', pid: a.id, mine: false }]);
});

test('쓰러진 나의 안내: 살리는 사람과 찬 만큼. 다 차기 전에는 100% 라고 하지 않고, 일어날 길이 없으면 빈 문자열', () => {
  const { w, ps, snap } = world(3);
  const [a, b, c] = ps as [Player, Player, Player];
  c.x = 2000;
  fell(b);
  const line = () => spectateLine(snap(b), names);
  a.x = 1000;
  tick(w);
  assert.equal(line(), '동료가 곁에 오면 다시 일어나요');
  a.x = b.x + 60;
  const seen = new Set<string>();
  for (let i = 0; i < raiseNeed(w) / DT - 1; i++) {
    tick(w);
    seen.add(line());
  }
  assert.deepEqual([...seen], [10, 20, 40, 50, 60, 80, 90].map((n) => `지우 님이 살리는 중 ${n}%`));
  a.x = 1000;
  tick(w);
  assert.equal(line(), '동료가 곁에 오면 다시 일어나요 (90%)');
  a.x = b.x + 50;
  c.x = b.x - 10;
  tick(w);
  assert.ok(b.alive, '둘이 살려 마저 찼다');
  fell(b);
  tick(w);
  assert.equal(line(), '동료 외 1명이 살리는 중 10%', '가까운 사람(이름을 모른다)이 앞에');
  w.time = STAGE_TIME;
  assert.equal(line(), '', '30분 뒤에는 꺼진다');
  w.time = 60;
  const watcher = addPlayer(w, 'w', true);
  assert.equal(spectateLine(snap(watcher), names), '', '몸이 없는 관전자');
  assert.equal(spectateLine(snap(a), names), '', '살아 있다');
  assert.deepEqual([0, 1, 4, 7].map(gaugePct), [0, 10, 50, 90]);
});

test('살릴 수 있는 때: 서 있는 사람이 있고 30분 전일 때만 (혼자 쓰러진 화면에 살리기 표시가 남지 않는다)', () => {
  const { w, ps, snap } = world(2);
  const [a, b] = ps as [Player, Player];
  fell(b);
  assert.equal(canRaise(snap(b)), true);
  fell(a);
  assert.equal(canRaise(snap(b)), false);
  assert.equal(spectateLine(snap(b), names), '');
  a.alive = true;
  w.time = STAGE_TIME;
  assert.equal(canRaise(snap(b)), false);
});

test('살리기 문구: 이름을 모르면 동료라고 하고, 살릴 수 없을 때는 살리라고 하지 않는다', () => {
  assert.equal(downText('지우', true), '💀 지우 님이 쓰러졌어요! 곁에 서 있으면 살려요');
  assert.equal(downText('지우', false), '💀 지우 님이 쓰러졌어요!');
  assert.equal(downText(undefined, true), '💀 동료가 쓰러졌어요! 곁에 서 있으면 살려요');
  assert.deepEqual([upText('지우', true), upText(undefined, true), upText('지우', false)], ['💚 지우 님을 살렸어요!', '💚 동료를 살렸어요!', '💚 지우 님이 다시 일어났어요!']);
  assert.deepEqual([meUpText(['민지']), meUpText(['민지', '지우', undefined]), meUpText([undefined]), meUpText([])], ['💚 민지 님이 살려 줬어요!', '💚 민지 님 외 2명이 살려 줬어요!', '💚 동료가 살려 줬어요!', '💚 다시 일어났어요!']);
});
