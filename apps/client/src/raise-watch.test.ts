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

test('살리던 동료가 카드를 고르는 동안: 곁에 있어도 게이지가 줄면 살리는 중이라고 하지 않는다. 다 고르거나 다른 동료가 오면 바로 풀린다', () => {
  const { w, ps, snap } = world(3);
  const [a, b, c] = ps as [Player, Player, Player];
  c.x = 2000;
  fell(b);
  const watch = new RaiseWatch();
  const line = (): string => {
    const s = snap(b);
    watch.update(s);
    return spectateLine(s, names, watch.stuck(b.id));
  };
  const run = (seconds: number): string[] => {
    const seen: string[] = [];
    for (let t = 0; t < seconds - 1e-6; t += DT) {
      tick(w);
      const now = line();
      if (seen.at(-1) !== now) seen.push(now);
    }
    return seen;
  };
  line();
  assert.ok(run(1.2).every((s) => /살리는 중/.test(s)));
  // 고르는 사람은 세지 않는다 (게이지 한 칸이 줄 때까지는 모른다)
  a.offers = ['regex'];
  const choosing = run(2);
  assert.match(choosing[0]!, /살리는 중/);
  assert.ok(choosing.slice(1).length > 0 && choosing.slice(1).every((s) => /^지우 님이 카드 고르는 중( \d+%)?$/.test(s)), choosing.join(' / '));
  assert.equal(watch.stuck(b.id), true);
  // 다른 동료가 곁에 오면 그 순간부터 살리는 중이다
  c.x = b.x + 60;
  assert.match(run(DT)[0]!, /살리는 중/);
  c.x = 2000;
  assert.match(run(1).at(-1)!, /카드 고르는 중/);
  // 다 골랐다: 한 칸 오르면 풀린다
  a.offers = null;
  assert.match(run(0.7).at(-1)!, /지우 님이 살리는 중/);
  // 곁을 떠나서 준 것은 고르는 것이 아니고, 돌아오면 바로 살리는 중이다
  a.x = 1000;
  assert.match(run(1).at(-1)!, /동료가 곁에 오면/);
  a.x = b.x + 60;
  assert.match(run(DT)[0]!, /살리는 중/);
  b.alive = true;
  line();
  assert.equal(watch.stuck(b.id), false);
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
