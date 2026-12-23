/** 장애 티켓 (1.2.0): 언제 생기고, 무엇으로 차고, 언제 치워지는지. 화면에 보내는 메시지도 여기서 본다 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { putChest } from './combat';
import {
  ADR_TIMES,
  DT,
  GUARD_SECONDS,
  GUARD_TOGETHER,
  MAX_CHESTS,
  STAGES,
  TICKETS,
  TICKET_BOSS_WAIT,
  TICKET_EVERY,
  TICKET_FIRST,
  TICKET_KINDS,
  TICKET_LAST,
  TICKET_LIMIT,
  TICKET_STEPS,
  addPlayer,
  createWorld,
  sfc32,
  step,
  ticketNow,
  type Player,
  type TicketKind,
  type TicketMsg,
  type World,
} from './index';

/** 적·아이템·레벨업이 끼어들지 않는 판. 티켓도 스스로 부르기 전에는 생기지 않는다 */
function quiet(n = 1, seed = 5): { w: World; ps: Player[] } {
  const w = createWorld(seed);
  const ps = Array.from({ length: n }, (_, i) => addPlayer(w, `p${i}`));
  for (const p of ps) {
    p.xpNext = 1e9;
    p.cd.console_log = 1e9;
    p.adrNo = ADR_TIMES.length;
  }
  w.itemCd = w.magnetCd = 1e9;
  w.tickets.next = 1e9;
  return { w, ps };
}
/** 티켓 말고는 아무 일도 없는 한 틱. 그 틱의 티켓 메시지를 돌려준다 */
function tick(w: World): TicketMsg[] {
  w.enemies.length = 0;
  w.hazards.length = 0;
  for (const p of w.players.values()) if (p.alive) p.hp = 1e6;
  w.events.length = 0;
  step(w, DT);
  return w.events.flatMap((e) => (e.type === 'ticket' ? [e.msg] : []));
}
/** 게임 시각을 옮긴다 */
const goTo = (w: World, time: number): void => {
  w.tick = Math.round(time / DT);
  w.time = w.tick * DT;
};
/** 정해 둔 종류의 티켓을 연다 (첫 사람에게서 멀리) */
function open(w: World, kind: TicketKind, at: [number, number][] = [[500, 0], [900, 0], [500, 400]]): void {
  w.ticket = { kind, points: at.slice(0, TICKETS[kind].spots), got: 0, until: w.time + TICKET_LIMIT };
}
const put = (p: Player, [x, y]: readonly number[]): void => {
  p.x = x!;
  p.y = y!;
};
const chests = (w: World): { x: number; y: number }[] => w.items.filter((it) => it.kind === 'chest');

test('티켓이 생기는 때: 2:30 부터 150초마다 27:30 까지. 보스가 막 나온 때와 고르는 중에는 미루고, 미룬 만큼 다음 것이 밀리지 않는다', () => {
  for (const stage of ['office', 'basement'] as const) {
    const { w, ps } = quiet(1, 11);
    w.stage = stage;
    w.tickets.next = TICKET_FIRST;
    const born: number[] = [];
    while (w.time < 29 * 60) {
      for (const m of tick(w)) if (m.state === 'new') born.push(w.time);
      ps[0]!.offers = null; // 결정·레벨업 창이 뜨면 바로 닫는다
    }
    assert.equal(born.length, 11, `${stage}: ${born}`);
    assert.ok(Math.abs(born[0]! - 150) < 1e-6 && born.at(-1)! < TICKET_LAST + 20);
    born.forEach((t, i) => {
      const due = TICKET_FIRST + i * TICKET_EVERY;
      const late = t - due;
      assert.ok(late >= -1e-6 && late < 12, `${stage} ${i}: ${late}초 늦게`);
      const m = Math.floor(t / 60);
      const boss = STAGES[stage].waves[m]?.boss || STAGES[stage].extraBosses.some((b) => b.minute === m);
      if (boss) assert.ok(t - m * 60 >= TICKET_BOSS_WAIT - 1e-6, `${stage}: 보스가 나온 지 ${t - m * 60}초`);
      if (boss && due % 60 === 0) assert.ok(late >= TICKET_BOSS_WAIT - 1e-6);
    });
  }
  // 누가 고르는 중이면 그 사람이 다 고를 때까지 기다린다
  const { w, ps } = quiet(2);
  goTo(w, 449);
  w.tickets.next = 450;
  ps[1]!.offers = ['coffee'];
  for (let i = 0; i < 100; i++) assert.deepEqual(tick(w), []);
  ps[1]!.offers = null;
  assert.equal(tick(w)[0]!.state, 'new');
  assert.equal(w.tickets.next, 600);
});

test('티켓은 살아 있는 사람에게서 정한 거리에, 정수 자리에 놓인다. 종류와 자리는 비밀 난수로 정한다', () => {
  const seen = new Set<TicketKind>();
  for (let seed = 1; seed <= 40; seed++) {
    const { w, ps } = quiet(2, seed);
    put(ps[0]!, [3000.4, -200.7]);
    put(ps[1]!, [-900, 40]);
    ps[1]!.alive = false;
    goTo(w, 160);
    w.tickets.next = 150;
    w.rng = () => assert.fail('보이는 난수를 썼다');
    w.spawnCd = 1e9;
    w.wave = 2;
    const [m] = tick(w);
    const def = TICKETS[m!.kind];
    seen.add(m!.kind);
    assert.deepEqual([m!.state, m!.points.length, m!.r, m!.left, m!.got], ['new', def.spots, def.r, TICKET_LIMIT, 0]);
    for (const [x, y] of m!.points) {
      assert.ok(Number.isInteger(x) && Number.isInteger(y));
      assert.ok(Math.abs(Math.hypot(x - ps[0]!.x, y - ps[0]!.y) - def.dist) < 1.5, '산 사람 둘레');
    }
    // 여럿이면 서로 떨어져 있다: 한 번에 두 곳에 닿지 않는다
    for (const [i, a] of m!.points.entries()) for (const b of m!.points.slice(i + 1)) assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > def.dist);
    // 화면이 받은 자리가 서버가 재는 자리다
    assert.deepEqual(m!.points, w.ticket!.points);
  }
  assert.equal(seen.size, TICKET_KINDS.length, [...seen].join());
});

test('서버 지키기: 원 안에서 모두 합쳐 8초. 나가도 채운 만큼 남고, 둘이면 1.5배 빠르다 (셋도 같다)', () => {
  const { w, ps } = quiet(3);
  const [a, b, c] = ps as [Player, Player, Player];
  for (const p of ps) put(p, [0, 0]);
  open(w, 'guard');
  assert.deepEqual(tick(w), [], '밖에 있으면 차지 않는다');
  assert.equal(w.ticket!.got, 0);
  put(a, [500 + TICKETS.guard.r - 1, 0]);
  const msgs: TicketMsg[] = [];
  for (let i = 0; i < 80; i++) msgs.push(...tick(w));
  assert.ok(Math.abs(w.ticket!.got - 4) < 1e-6, '4초');
  assert.deepEqual(msgs.map((m) => m.got), [1, 2, 3, 4, 5, 6, 7, 8], '16분의 1 이 찰 때마다 한 번만 보낸다');
  assert.ok(msgs.every((m) => m.state === 'step'));
  put(a, [500 + TICKETS.guard.r + 1, 0]);
  for (let i = 0; i < 40; i++) assert.deepEqual(tick(w), []);
  assert.ok(Math.abs(w.ticket!.got - 4) < 1e-6, '남는다');
  put(a, [500, 0]);
  put(b, [500, 0]);
  tick(w);
  assert.ok(Math.abs(w.ticket!.got - 4 - DT * GUARD_TOGETHER) < 1e-6);
  put(c, [500, 0]);
  tick(w);
  assert.ok(Math.abs(w.ticket!.got - 4 - 2 * DT * GUARD_TOGETHER) < 1e-6);
  let end: TicketMsg | undefined;
  let ticks = 0;
  while (!end && ticks++ < 200) end = tick(w).find((m) => m.state !== 'step');
  assert.deepEqual([end!.state, end!.got, w.ticket, w.tickets.closed], ['done', TICKET_STEPS, null, 1]);
  assert.equal(ticks, Math.ceil((GUARD_SECONDS - 4) / (DT * GUARD_TOGETHER)) - 2);
});

test('핫픽스 배달은 차례로, 로그 수집은 아무 차례로. 들를 때마다 알린다', () => {
  const { w, ps } = quiet();
  const p = ps[0]!;
  put(p, [0, 0]);
  open(w, 'deliver');
  put(p, w.ticket!.points[1]!);
  assert.deepEqual(tick(w), [], '두 번째 자리에 먼저 가도 소용없다');
  put(p, w.ticket!.points[0]!);
  assert.deepEqual(tick(w).map((m) => [m.state, m.got]), [['step', 1]]);
  assert.deepEqual(tick(w), [], '서 있어도 다시 세지 않는다');
  put(p, [900 + TICKETS.deliver.r - 1, 0]);
  assert.deepEqual(tick(w).map((m) => [m.state, m.got]), [['done', 2]]);
  assert.deepEqual([chests(w).length, chests(w)[0]!.x, chests(w)[0]!.y], [1, 900, 0], '마지막 자리에 상자');

  w.items.length = 0;
  put(p, [0, 0]);
  open(w, 'collect');
  const [p0, p1, p2] = w.ticket!.points;
  const got: [string, number][] = [];
  for (const at of [p2!, p2!, p0!, [0, 0], p1!]) {
    put(p, at);
    got.push(...tick(w).map((m): [string, number] => [m.state, m.got]));
  }
  assert.deepEqual(got, [['step', 4], ['step', 5], ['done', 7]]);
  assert.deepEqual([chests(w)[0]!.x, chests(w)[0]!.y], p1);
});

test('쓰러진 사람과 고르는 사람은 세지 않는다', () => {
  for (const kind of TICKET_KINDS) {
    const { w, ps } = quiet(3);
    const [a, b, c] = ps as [Player, Player, Player];
    open(w, kind);
    put(a, [0, 0]);
    put(b, w.ticket!.points[0]!);
    put(c, w.ticket!.points[0]!);
    b.alive = false;
    b.hp = 0;
    c.offers = ['coffee'];
    for (let i = 0; i < 20; i++) assert.deepEqual(tick(w), [], kind);
    assert.equal(w.ticket!.got, 0, kind);
    c.offers = null;
    tick(w);
    assert.ok(w.ticket!.got > 0, kind);
  }
});

test('시간이 다 되면 치운다 (벌은 없다). 마지막 틱에 해냈으면 해낸 것이다. 월드가 멈춘 동안에는 흐르지 않는다', () => {
  for (const kind of TICKET_KINDS) {
    const { w, ps } = quiet();
    put(ps[0]!, [0, 0]);
    open(w, kind);
    let end: TicketMsg | undefined;
    let ticks = 0;
    while (!end && ticks++ < 2000) {
      if (ticks === 100) {
        ps[0]!.offers = ['coffee'];
        for (let i = 0; i < 200; i++) assert.deepEqual(tick(w), []);
        ps[0]!.offers = null;
      }
      end = tick(w)[0];
    }
    assert.deepEqual([end!.state, end!.left, ticks, w.ticket, w.tickets.closed, chests(w).length], ['fail', 0, TICKET_LIMIT / DT, null, 0, 0], kind);
  }
  const { w, ps } = quiet();
  open(w, 'deliver');
  w.ticket!.got = 1;
  w.ticket!.until = w.time + DT;
  put(ps[0]!, w.ticket!.points[1]!);
  assert.equal(tick(w)[0]!.state, 'done');
});

test('결전이 시작되면 열려 있던 티켓을 치우고, 그동안에는 새로 만들지 않는다. 27:30 의 티켓은 28:00 까지만 준다', () => {
  const { w, ps } = quiet();
  put(ps[0]!, [0, 0]);
  goTo(w, 27 * 60 + 20);
  open(w, 'guard');
  w.finale.at = w.time;
  assert.deepEqual(tick(w).map((m) => m.state), ['off'], '놓친 것이 아니다: 화면이 조용히 지운다');
  assert.equal(w.ticket, null);
  w.tickets.next = w.time;
  for (let i = 0; i < 40; i++) assert.deepEqual(tick(w), []);
  w.finale.at = null;
  goTo(w, TICKET_LAST);
  w.tickets.next = TICKET_LAST;
  const [m] = tick(w);
  assert.deepEqual([m!.state, m!.left], ['new', 30]);
  // 너무 늦었으면 아예 만들지 않는다
  const late = quiet();
  goTo(late.w, 27 * 60 + 45);
  late.w.tickets.next = TICKET_LAST;
  assert.deepEqual(tick(late.w), []);
  // 30분 뒤에도 없다
  const over = quiet();
  goTo(over.w, 1801);
  over.w.overtime = true;
  over.w.tickets.next = 0;
  assert.deepEqual(tick(over.w), []);
});

test('보상: 산 사람 수만큼, 서로 떨어뜨려 놓는다. 1단계 상자이고 상한을 넘지 않는다', () => {
  const { w, ps } = quiet(4);
  ps[3]!.alive = false;
  ps[2]!.offers = ['coffee']; // 고르는 중이어도 몫은 있다
  for (const p of ps) put(p, [0, 0]);
  open(w, 'guard');
  w.ticket!.got = GUARD_SECONDS - DT;
  put(ps[0]!, [500, 60]);
  assert.equal(tick(w)[0]!.state, 'done');
  const got = w.items.filter((it) => it.kind === 'chest');
  assert.equal(got.length, 3);
  for (const it of got) assert.deepEqual([it.chest, it.yolo, it.ttl], [[1, 0, 0, 0], undefined, Infinity]);
  for (const [i, a] of got.entries()) for (const b of got.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 28, '하나를 열다 옆의 것까지 열지 않는다');

  // 맵이 상자로 가득하면 넘치는 몫을 놓지 않는다 (오래된 보스 상자는 하나만 밀려난다)
  w.items.length = 0;
  for (let i = 0; i < MAX_CHESTS; i++) putChest(w, 5000 + i * 50, 5000, [2, 3, 10, 100]);
  open(w, 'guard');
  w.ticket!.got = GUARD_SECONDS - DT;
  tick(w);
  assert.equal(chests(w).length, MAX_CHESTS);
  assert.equal(w.items.filter((it) => it.chest![0] === 2).length, MAX_CHESTS - 1);
});

test('도중에 온 사람에게 알리는 메시지: 지금까지 찬 만큼과 남은 시간. 티켓이 없으면 null', () => {
  const { w, ps } = quiet();
  assert.equal(ticketNow(w), null);
  open(w, 'guard');
  put(ps[0]!, w.ticket!.points[0]!);
  for (let i = 0; i < 25; i++) tick(w);
  assert.deepEqual(ticketNow(w), { t: 'ticket', state: 'step', kind: 'guard', points: [[500, 0]], r: 90, left: TICKET_LIMIT - 1, got: 2 });
});

test('티켓은 보이는 난수를 한 번도 쓰지 않는다: 티켓이 있든 없든 적은 똑같이 나온다', () => {
  const run = (next: number): string => {
    const w = createWorld(77, sfc32([1, 2, 3, 4]));
    const p = addPlayer(w, 'a');
    goTo(w, 149);
    w.tickets.next = next;
    for (let i = 0; i < 200; i++) {
      p.hp = 1e6;
      p.xpNext = 1e9;
      step(w, DT);
    }
    return JSON.stringify(w.enemies.map((e) => [e.type, e.x, e.y]));
  };
  assert.equal(run(150), run(1e9));
});
