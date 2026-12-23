/** 1.2.0 의 새 메시지가 방을 지나는 길: 결정(adr), 상자 창 닫기(opened), 티켓, 적의 예고 공격, 판 끝의 won. 규칙 자체의 테스트는 shared 에 있다 */
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { WebSocket } from 'ws';
import { ADR_KEY, CHEST_OPENING_SECONDS, SnapshotDecoder, addHazard, maxHpOf, openAdr, type ServerMsg, type Snapshot, type TicketMsg } from '@friday-deploy/shared';
import type { RunReport } from './leaderboard';
import { RoomManager, type Conn, type Room } from './room';
import { sign } from './security';

mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });

class Peer {
  readyState = 1;
  readonly OPEN = 1;
  bufferedAmount = 0;
  snaps: Snapshot[] = [];
  msgs: ServerMsg[] = [];
  private dec = new SnapshotDecoder();
  send(data: string | Uint8Array): void {
    if (typeof data === 'string') this.msgs.push(JSON.parse(data) as ServerMsg);
    else this.snaps.push(this.dec.decode(data));
  }
  close(): void {
    this.readyState = 3;
  }
  terminate(): void {
    this.readyState = 3;
  }
  get ws(): WebSocket {
    return this as unknown as WebSocket;
  }
  of<T extends ServerMsg['t']>(t: T): Extract<ServerMsg, { t: T }>[] {
    return this.msgs.filter((m): m is Extract<ServerMsg, { t: T }> => m.t === t);
  }
}
const join = (room: Room, name: string): { conn: Conn; peer: Peer } => {
  const peer = new Peer();
  return { conn: room.join(peer.ws, `sid-${name}`, name), peer };
};
let seq = 0;
/** 쓰러지지 않고 입력이 끊긴 것으로도 보이지 않게 n 틱을 돌린다 */
function play(room: Room, conns: Conn[], n: number): void {
  for (let i = 0; i < n; i++) {
    for (const c of conns) {
      const p = room.world.players.get(c.pid)!;
      if (p.alive) p.hp = maxHpOf(p);
      p.xpNext = 1e9;
      if (i % 10 === 0) room.onInput(c, ++seq, 0, 0);
    }
    mock.timers.tick(50);
  }
}

test('결정: 레벨업과 같은 길로 보내고 고른다. 새로고침의 열쇠는 레벨과 겹치지 않는다', () => {
  const room = new RoomManager().create('solo')!;
  const { conn, peer } = join(room, 'a');
  play(room, [conn], 5);
  const p = room.world.players.get(conn.pid)!;
  openAdr(room.world, p, 2, ['yolo', 'micro', 'gc']);
  play(room, [conn], 1);
  const [msg] = peer.of('adr');
  assert.deepEqual([msg!.n, msg!.choices, msg!.timeout, msg!.key, msg!.rerolls], [2, ['yolo', 'micro', 'gc'], 20, ADR_KEY + 2, p.rerolls]);
  assert.equal(peer.of('levelup').length, 0);
  assert.equal(room.world.paused, true, '혼자면 고르는 동안 멈춘다');
  // 레벨업 창을 두고 온 늦은 새로고침은 이 창에 쓰이지 않는다 (지금 창을 한 번 다시 보내기만 한다)
  room.onReroll(conn, p.level);
  room.onReroll(conn, p.level);
  assert.deepEqual([peer.of('adr').length, p.adrOffers], [2, ['yolo', 'micro', 'gc']]);
  // 새로고침해서 다시 붙어도 같은 창이다
  const back = new Peer();
  room.disconnect(conn, peer.ws, true);
  assert.equal(room.resume(conn.key, back.ws), conn);
  assert.deepEqual(back.of('adr').map((m) => [m.n, m.choices]), [[2, ['yolo', 'micro', 'gc']]]);
  room.onPause(conn, false);
  assert.equal(room.onPick(conn, 3), false, '번호가 범위 밖이면 위반');
  assert.equal(room.onPick(conn, 1), true);
  assert.deepEqual([p.adr, p.offers, p.adrOffers], [['micro'], null, []]);
  play(room, [conn], 2);
  assert.deepEqual(back.snaps.at(-1)!.me.adr, ['micro'], '고른 결정이 스냅샷에 실린다');
  assert.equal(room.onPick(conn, 0), true, '창이 닫힌 뒤의 늦은 클릭은 조용히 넘긴다');
  room.leave(conn);
});

test('상자 창: 보는 동안 월드가 멈추고, 그사이 뜬 선택지는 닫힌 뒤에 간다. 늦거나 두 번 온 opened 는 아무 일도 하지 않는다', () => {
  const room = new RoomManager().create('solo')!;
  const { conn, peer } = join(room, 'a');
  play(room, [conn], 5);
  assert.equal(room.world.solo, true);
  const p = room.world.players.get(conn.pid)!;
  room.onOpened(conn, 0); // 열린 상자가 없다
  const open = (): void => {
    p.opening = CHEST_OPENING_SECONDS;
    p.chestNo++;
    p.offers = ['coffee'];
    p.offerKind = 'up';
    p.offerTimer = 0;
    room.world.events.push({ type: 'offers', pid: p.id });
  };
  open();
  const at = room.world.tick;
  play(room, [conn], 40);
  assert.deepEqual([room.world.tick, room.world.paused, peer.of('levelup').length, p.offerTimer], [at, true, 0, 0], '멈춰 있고, 선택지는 아직');
  // 아직 보여 주지 않은 선택지에 늦은 클릭이나 새로고침이 쓰이지 않는다 (위반도 아니다)
  assert.equal(room.onPick(conn, 0), true);
  assert.equal(room.onPick(conn, 99), true);
  room.onReroll(conn, p.level);
  assert.deepEqual([p.offers, peer.of('levelup').length], [['coffee'], 0]);
  // 멈춘 동안에도 화면이 통신이 막힌 줄 알지 않게 1초에 한 장은 간다
  const still = peer.snaps.length;
  play(room, [conn], 40);
  assert.deepEqual([peer.snaps.length - still, peer.snaps.slice(still).every((s) => s.paused)], [2, true]);
  // 앞 상자를 닫으며 보낸 것이 이제야 왔다: 지금 창은 그대로다
  room.onOpened(conn, 0);
  assert.ok(p.opening > 0 && p.chestNo === 1);
  room.onOpened(conn, 1);
  play(room, [conn], 1);
  assert.deepEqual(peer.of('levelup').map((m) => m.timeout), [20], '닫히자 선택지가 처음부터 센 시간으로 온다');
  assert.equal(room.onPick(conn, 0), true);
  room.onOpened(conn, 1);
  play(room, [conn], 1);
  assert.equal(room.world.tick, at + 1, '고르면 이어진다');
  // 알리지 않아도 시간이 지나면 저절로
  open();
  play(room, [conn], CHEST_OPENING_SECONDS * 20 - 1);
  assert.equal(peer.of('levelup').length, 1);
  play(room, [conn], 1);
  assert.equal(peer.of('levelup').length, 2);
  // 창을 보다가 연결이 끊기면, 돌아온 새 화면에는 창이 없다: 바로 선택지로
  p.offers = null;
  open();
  play(room, [conn], 1);
  const back = new Peer();
  room.disconnect(conn, peer.ws, true);
  room.resume(conn.key, back.ws);
  assert.deepEqual([p.opening, back.of('levelup').length], [0, 1]);
  // 이어 가도 같은 창을 두 번 보내지 않는다
  room.onPause(conn, false);
  play(room, [conn], 3);
  assert.equal(back.of('levelup').length, 1);
  room.leave(conn);
});

test('상자 창을 보다가 메뉴를 열면 상자의 시간도 멈춘다. 멈춘 채로 닫아도 기다리던 선택지가 바로 온다', () => {
  const room = new RoomManager().create('solo')!;
  const { conn, peer } = join(room, 'a');
  play(room, [conn], 5);
  const p = room.world.players.get(conn.pid)!;
  Object.assign(p, { opening: CHEST_OPENING_SECONDS, offers: ['coffee'], offerKind: 'up', offerTimer: 0 });
  play(room, [conn], 20);
  const left = p.opening;
  assert.ok(left < CHEST_OPENING_SECONDS - 0.9);
  room.onPause(conn, true);
  mock.timers.tick(10_000);
  assert.equal(p.opening, left);
  room.onOpened(conn, p.chestNo);
  assert.deepEqual([p.opening, peer.of('levelup').length], [0, 1]);
  room.onPause(conn, false);
  play(room, [conn], 1);
  assert.deepEqual([room.world.paused, p.offers], [true, ['coffee']], '선택지가 남아 있으니 아직 멈춰 있다');
  room.leave(conn);
});

test('동료의 진화: 함께 하는 사람에게만 알린다. 연 사람에게는 상자 메시지에 저마다의 단계가 실린다', () => {
  const room = new RoomManager().create('coop')!;
  const a = join(room, 'a');
  const b = join(room, 'b');
  room.onStart(a.conn);
  play(room, [a.conn, b.conn], 2);
  room.world.events.push({ type: 'chest', pid: a.conn.pid, no: 1, items: ['debugger', 'coffee'], levels: [1, 3], pay: 0, heal: 0 });
  play(room, [a.conn, b.conn], 1);
  assert.deepEqual([a.peer.of('chest'), b.peer.of('chest')], [[{ t: 'chest', no: 1, items: ['debugger', 'coffee'], levels: [1, 3], pay: 0, heal: 0 }], []]);
  assert.deepEqual([a.peer.of('evolved'), b.peer.of('evolved')], [[], [{ t: 'evolved', by: a.conn.pid, id: 'debugger' }]]);
  room.leave(a.conn);
  room.leave(b.conn);
});

test('함께 하는 방은 상자를 열어도 멈추지 않는다 (world.solo 가 꺼져 있다)', () => {
  const room = new RoomManager().create('coop')!;
  const { conn } = join(room, 'a');
  assert.equal(room.world.solo, false);
  room.leave(conn);
});

test('티켓: 이벤트에 실은 메시지가 방의 모두에게 그대로 간다', () => {
  const room = new RoomManager().create('coop')!;
  const a = join(room, 'a');
  const b = join(room, 'b');
  room.onStart(a.conn);
  play(room, [a.conn, b.conn], 2);
  const msg: TicketMsg = { t: 'ticket', state: 'new', kind: 'deliver', points: [[10, 20], [-30, 40]], r: 26, left: 45, got: 0 };
  room.world.events.push({ type: 'ticket', msg });
  play(room, [a.conn, b.conn], 1);
  for (const { peer } of [a, b]) assert.deepEqual(peer.of('ticket'), [msg]);
  room.leave(a.conn);
  room.leave(b.conn);
});

test('예고 공격: 한 사람에게 한 번만 보낸다. 가까워진 사람, 이어받은 사람, 멈췄다 이어 간 화면은 그때 받는다', () => {
  const room = new RoomManager().create('coop')!;
  const a = join(room, 'a');
  const b = join(room, 'b');
  room.onStart(a.conn);
  play(room, [a.conn, b.conn], 2);
  const pa = room.world.players.get(a.conn.pid)!;
  const pb = room.world.players.get(b.conn.pid)!;
  pb.x = pa.x + 3000;
  const h = addHazard(room.world, { kind: 'pool', x: pa.x + 50, y: pa.y, r: 24, warn: 30, live: 400, power: 8 })!;
  play(room, [a.conn, b.conn], 10);
  const ids = (peer: Peer): number[] => peer.snaps.flatMap((s) => s.d.map((d) => d[0]));
  assert.deepEqual([ids(a.peer), ids(b.peer)], [[h.id], []], '멀리 있는 사람은 아직');
  pb.x = pa.x;
  play(room, [a.conn, b.conn], 10);
  assert.deepEqual([ids(a.peer), ids(b.peer)], [[h.id], [h.id]]);
  const late = b.peer.snaps.find((s) => s.d.length > 0)!;
  assert.equal(late.d[0]![11], late.tick - h.born, '늦게 받아도 언제 생겼는지 안다');
  // 쓰러지거나 일어나면 스냅샷은 처음부터 다시 가지만, 화면은 받아 둔 구역을 잊지 않는다: 다시 보내지 않는다
  pb.alive = false;
  play(room, [a.conn, b.conn], 3);
  pb.alive = true;
  play(room, [a.conn, b.conn], 3);
  assert.deepEqual([ids(b.peer), b.peer.snaps.at(-1)!.me.alive], [[h.id], true]);
  const back = new Peer();
  room.disconnect(a.conn, a.peer.ws, true);
  room.resume(a.conn.key, back.ws);
  play(room, [a.conn, b.conn], 3);
  assert.deepEqual(ids(back), [h.id], '다시 붙은 사람');
  // 없어진 구역은 기억에서도 지운다
  room.world.hazards = [];
  play(room, [a.conn, b.conn], 1);
  assert.deepEqual([a.conn.hazSeen.size, b.conn.hazSeen.size], [0, 0]);
  room.leave(a.conn);
  room.leave(b.conn);
});

test('판 끝: 이긴 채로 끝난 판에만 won 이 붙는다', () => {
  for (const won of [false, true]) {
    const room = new RoomManager().create('solo')!;
    const { conn, peer } = join(room, 'a');
    play(room, [conn], 3);
    Object.assign(room.world, { tick: 36_000, time: 1800, won, over: true });
    room.world.events.push({ type: 'over' });
    mock.timers.tick(50);
    const [over] = peer.of('over');
    assert.deepEqual([over!.won, over!.cleared, over!.result.time], [won || undefined, true, 1800]);
  }
});

test('판 끝: 회고가 한 번 실린다. 서명에는 들어가지 않고, 순위표에는 결정과 이긴 것만 남는다. 관전만 한 사람에게는 없다', () => {
  const runs: RunReport[] = [];
  const room = new RoomManager((r) => (runs.push(r), 1)).create('coop')!;
  const a = join(room, 'a');
  const b = join(room, 'b');
  room.onStart(a.conn);
  play(room, [a.conn, b.conn], 3);
  const late = join(room, 'late'); // 도중에 와서 관전만 한다
  room.world.players.get(late.conn.pid)!.body = false;
  room.world.players.get(late.conn.pid)!.alive = false;
  const pa = room.world.players.get(a.conn.pid)!;
  pa.adr.push('gc', 'yolo');
  pa.log.dealt.console_log = 41.6;
  pa.log.adr.push(['gc', 120], ['yolo', 300]);
  Object.assign(room.world, { tick: 36_000, time: 1800, won: true, over: true });
  room.world.events.push({ type: 'over' });
  mock.timers.tick(50);
  const over = a.peer.of('over')[0]!;
  assert.deepEqual([over.report!.dealt, over.report!.adr.length, over.report!.pace.length], [[[0, 42]], 2, 30]);
  assert.equal(over.sig, sign(JSON.stringify(over.result)), '서명은 결과에만');
  assert.ok(!JSON.stringify(over.result).includes('dealt'));
  assert.ok(b.peer.of('over')[0]!.report);
  assert.ok(!('report' in late.peer.of('over')[0]!));
  assert.deepEqual([runs[0]!.adrsBy, runs[0]!.sev1, 'report' in runs[0]!], [[['gc', 'yolo'], []], true, false]);
});

test('결정: 2분에 저절로 뜨고, 고르는 중에 새로고침해도 같은 창이고, 도중에 멈춰도 제한 시간이 흐르지 않는다', () => {
  const room = new RoomManager().create('solo')!;
  const { conn, peer } = join(room, 'a');
  play(room, [conn], 5);
  const w = room.world;
  w.tick = 2398;
  w.time = 119.9;
  play(room, [conn], 3);
  const p = w.players.get(conn.pid)!;
  const [msg] = peer.of('adr');
  assert.deepEqual([msg!.n, msg!.choices, msg!.rerollable], [1, p.adrOffers, true]);
  room.onPause(conn, true);
  play(room, [conn], 20 * 30);
  assert.deepEqual([p.adr, p.adrOffers.length], [[], 3], '일시정지한 30초는 고르는 시간에 들어가지 않는다');
  room.onPause(conn, false);
  room.onReroll(conn, msg!.key);
  mock.timers.tick(50);
  const fresh = peer.of('adr').at(-1)!;
  assert.deepEqual([fresh.key, fresh.rerolls], [msg!.key, msg!.rerolls - 1]);
  assert.ok(fresh.choices.every((id) => !msg!.choices.includes(id)));
  play(room, [conn], 20 * 21);
  assert.deepEqual(p.adr, [fresh.choices[0]], '20초 뒤 첫 장');
  assert.equal(peer.snaps.at(-1)!.me.adr[0], fresh.choices[0], '스냅샷에도 실린다');
});
