/** 쓰러진 동료 살리기 (1.2.0): 게이지가 오르내리는 규칙, 팀 전체로 세는 횟수, 꺼지는 때, 일어난 뒤의 상태와 스냅샷 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DT,
  RAISE_DECAY,
  RAISE_EXTRA,
  RAISE_MAX,
  RAISE_RADIUS,
  REVIVE_BLAST_RADIUS,
  REVIVE_SHIELD_SECONDS,
  STAGE_TIME,
  SnapshotDecoder,
  SnapshotEncoder,
  addPlayer,
  buildSnapshot,
  createWorld,
  maxHpOf,
  raiseNeed,
  removePlayer,
  setInput,
  spawnEnemy,
  step,
  type Player,
  type World,
} from './index';

function quiet(n: number, seed = 5): { w: World; ps: Player[] } {
  const w = createWorld(seed);
  const ps = Array.from({ length: n }, (_, i) => addPlayer(w, `p${i}`));
  for (const [i, p] of ps.entries()) {
    p.xpNext = 1e9;
    p.cd.console_log = 1e9;
    p.x = i * 1000;
    p.y = 0;
  }
  w.itemCd = w.magnetCd = w.tickets.next = 1e9;
  return { w, ps };
}
function tick(w: World, n = 1): void {
  for (let i = 0; i < n; i++) {
    w.enemies.length = 0;
    w.hazards.length = 0;
    step(w, DT);
  }
}
const fell = (p: Player): void => {
  p.alive = false;
  p.hp = 0;
  p.dx = p.dy = 0;
};
const by = (p: Player, grave: Player, d = 20): void => {
  p.x = grave.x + d;
  p.y = grave.y;
};
const close = (a: number, b: number, why?: string): void => assert.ok(Math.abs(a - b) < 1e-6, `${why ?? ''} ${a} != ${b}`);

test('살리기: 묘비 75px 안에 서 있으면 1초에 1, 한 명 늘 때마다 0.5 더. 아무도 없으면 1초에 0.5 씩 준다', () => {
  const { w, ps } = quiet(4);
  const [a, b, c, d] = ps as [Player, Player, Player, Player];
  fell(a);
  tick(w, 20);
  assert.equal(a.lift, 0, '아무도 없으면 0 아래로 내려가지 않는다');
  by(b, a, RAISE_RADIUS + 1);
  tick(w, 20);
  assert.equal(a.lift, 0, '76px 은 멀다');
  by(b, a, RAISE_RADIUS);
  tick(w, 20);
  close(a.lift, 1, '한 명');
  by(c, a, -30);
  tick(w, 10);
  close(a.lift, 1 + 0.5 * (1 + RAISE_EXTRA), '두 명');
  by(b, a, 500);
  by(c, a, 600);
  tick(w, 20);
  close(a.lift, 1.75 - RAISE_DECAY, '아무도 없다');
  // 고르는 중인 사람과 쓰러진 사람은 세지 않는다
  by(b, a);
  b.offers = ['coffee'];
  by(d, a);
  fell(d);
  const was = a.lift;
  tick(w, 10);
  close(a.lift, was - 0.25, '고르는 사람은 세지 않는다');
  assert.equal(a.alive, false);
});

test('다 차면 그 자리에서 일어난다: 체력 절반, 잠깐 무적, 둘레의 적을 밀어낸다. 레벨과 무기는 그대로', () => {
  const { w, ps } = quiet(2);
  const [a, b] = ps as [Player, Player];
  a.level = 9;
  a.up = { console_log: 4, coffee: 2 };
  a.moveTime = 30;
  fell(a);
  by(b, a);
  const need = raiseNeed(w);
  assert.equal(need, 2);
  tick(w, need / DT - 1);
  assert.equal(a.alive, false, '한 틱 모자라다');
  const e = spawnEnemy(w, 'tech_debt', b, a.x + 10, a.y);
  step(w, DT);
  assert.equal(a.alive, true);
  assert.deepEqual([a.x, a.y, a.hp, a.shield, a.lift, a.moveTime, w.raised], [0, 0, Math.ceil(maxHpOf(a) / 2), REVIVE_SHIELD_SECONDS, 0, 0, 1]);
  assert.deepEqual([a.level, a.up], [9, { console_log: 4, coffee: 2 }]);
  close(Math.hypot(e.x - a.x, e.y - a.y), REVIVE_BLAST_RADIUS);
  // 다음 틱부터 입력대로 걷는다
  setInput(w, a.id, 1, 0);
  tick(w);
  assert.ok(a.x > 1);
});

test('필요한 시간은 팀이 살린 만큼 늘어 4초까지. 나갔다 들어와도 되돌아가지 않는다', () => {
  const { w, ps } = quiet(2);
  const [a, b] = ps as [Player, Player];
  const took: number[] = [];
  for (let i = 0; i < 7; i++) {
    fell(a);
    by(b, a);
    let n = 0;
    while (!a.alive && n < 1000) {
      tick(w);
      n++;
    }
    took.push(n * DT);
  }
  assert.deepEqual(took.map((s) => Math.round(s * 100) / 100), [2, 3, RAISE_MAX, RAISE_MAX, RAISE_MAX, RAISE_MAX, RAISE_MAX]);
  removePlayer(w, b.id);
  const back = addPlayer(w, 'b');
  back.xpNext = 1e9;
  back.cd.console_log = 1e9;
  fell(a);
  by(back, a);
  assert.equal(raiseNeed(w), RAISE_MAX);
});

test('둘이 나란히 쓰러졌으면 함께 차고, 막 일어난 사람은 그 틱에는 남을 살리지 않는다', () => {
  for (const flip of [false, true]) {
    const { w, ps } = quiet(3);
    const [a, b, c] = (flip ? [ps[1], ps[0], ps[2]] : ps) as [Player, Player, Player];
    fell(a);
    fell(b);
    b.x = a.x + 30;
    by(c, a, 15);
    a.lift = raiseNeed(w) - DT;
    b.lift = 1;
    tick(w);
    assert.equal(a.alive, true);
    close(b.lift, 1 + DT, '차례와 상관없이 한 명 몫');
    tick(w);
    close(b.lift, 1 + DT + 1.5 * DT, '이제 둘이 살린다');
  }
});

test('30분 뒤에는 꺼진다: 차 있던 게이지도 비운다', () => {
  for (const overtime of [true, false]) {
    const { w, ps } = quiet(2);
    const [a, b] = ps as [Player, Player];
    fell(a);
    by(b, a);
    a.lift = raiseNeed(w) - 0.01;
    w.tick = STAGE_TIME / DT;
    w.overtime = overtime;
    b.shield = 1e9;
    tick(w, 80);
    assert.deepEqual([a.alive, a.lift, w.raised], [false, 0, 0]);
  }
});

test('마지막 한 사람이 살리다 같은 틱에 쓰러지면 살아나지 않고 판이 끝난다 (살리는 사람은 무적이 아니다)', () => {
  const { w, ps } = quiet(2);
  const [a, b] = ps as [Player, Player];
  fell(a);
  by(b, a);
  tick(w, 5);
  a.lift = raiseNeed(w) - DT;
  b.hp = 0.01;
  spawnEnemy(w, 'tech_debt', b, b.x + 3, b.y).spd = 0;
  step(w, DT);
  assert.deepEqual([a.alive, b.alive, w.raised], [false, false, 0]);
  step(w, DT);
  assert.equal(w.over, true);
});

test('살리는 도중 나가면 줄어들고, 관전으로 들어온 사람은 살릴 것도 없고 살리지도 못한다. 혼자면 아무 일도 없다', () => {
  const { w, ps } = quiet(3);
  const [a, b, c] = ps as [Player, Player, Player];
  c.x = 5000;
  fell(a);
  by(b, a);
  tick(w, 20);
  removePlayer(w, b.id);
  tick(w, 10);
  close(a.lift, 1 - 5 * DT);
  const watcher = addPlayer(w, 'w', true);
  watcher.x = c.x;
  watcher.y = c.y;
  tick(w, 100);
  assert.deepEqual([watcher.alive, watcher.lift, a.lift], [false, 0, 0]);

  const solo = quiet(1);
  fell(solo.ps[0]!);
  tick(solo.w, 3);
  assert.equal(solo.w.over, true);
});

test('스냅샷: 게이지는 모두에게 가고, 일어난 장면은 처음부터 다시 보낸 것과 똑같이 풀린다', () => {
  const { w, ps } = quiet(2);
  const [a, b] = ps as [Player, Player];
  const enc = new SnapshotEncoder();
  const dec = new SnapshotDecoder();
  const see = (pid: number) => dec.decode(enc.encode(buildSnapshot(w, pid)!));
  fell(a);
  by(b, a);
  const seen: number[] = [];
  let up = false;
  for (let i = 0; i < 70; i++) {
    tick(w);
    const s = see(a.id);
    const row = s.p.find((p) => p[0] === a.id)!;
    if (seen.at(-1) !== row[13]) seen.push(row[13]);
    assert.equal(s.me.alive, a.alive);
    if (a.alive) {
      up = true;
      assert.deepEqual([row[4], row[13], s.me.hp], [1, 0, Math.ceil(a.hp)]);
      assert.deepEqual(s.view, [a.x, a.y], '시점이 캐릭터로 돌아왔다');
    }
  }
  assert.ok(up);
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 6, 7, 0]);
});
