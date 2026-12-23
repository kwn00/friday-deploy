/** 1.2.0 의 티켓과 살리기가 방을 지나는 길: 도중 합류·이어받기·일시정지·끊김·나감. 규칙 자체의 테스트는 shared 의 ticket.test.ts 와 raise.test.ts 에 있다 */
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { WebSocket } from 'ws';
import { SnapshotDecoder, TICKET_LIMIT, maxHpOf, raiseNeed, type ServerMsg, type Snapshot } from '@friday-deploy/shared';
import { RoomManager, type Conn, type Room } from './room';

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
interface Seat {
  conn: Conn;
  peer: Peer;
}
const join = (room: Room, name: string): Seat => {
  const peer = new Peer();
  return { conn: room.join(peer.ws, `sid-${name}`, name), peer };
};
let seq = 0;
/** 적·아이템 없이 n 틱. 산 사람은 체력이 줄지 않고, 붙어 있는 연결은 입력이 끊긴 것으로 보이지 않는다 */
function play(room: Room, seats: Seat[], n: number, dx = 0): void {
  for (let i = 0; i < n; i++) {
    const w = room.world;
    w.enemies.length = 0;
    w.items.length = 0;
    w.itemCd = w.magnetCd = 1e9;
    for (const p of w.players.values()) {
      if (p.alive) p.hp = maxHpOf(p);
      p.xpNext = 1e9;
      p.cd.console_log = 1e9;
    }
    if (i % 10 === 0) for (const { conn, peer } of seats) if (peer.readyState === 1) room.onInput(conn, ++seq, dx, 0);
    mock.timers.tick(50);
  }
}
const bodyOf = (room: Room, s: Seat) => room.world.players.get(s.conn.pid)!;
function fell(room: Room, s: Seat): void {
  const p = bodyOf(room, s);
  p.alive = false;
  p.hp = 0;
  p.dx = p.dy = 0;
}
function coop(...names: string[]): { room: Room; seats: Seat[] } {
  const room = new RoomManager().create('coop')!;
  const seats = names.map((n) => join(room, n));
  room.onStart(seats[0]!.conn);
  room.world.tickets.next = 1e9;
  play(room, seats, 2);
  return { room, seats };
}

test('티켓: 도중에 온 사람과 이어받은 사람은 지금까지 찬 만큼을 받는다. 닫힌 뒤에 온 사람은 받지 않는다', () => {
  const { room, seats } = coop('a', 'b');
  const [a, b] = seats as [Seat, Seat];
  assert.equal(a.peer.of('ticket').length, 0);
  const w = room.world;
  const p = bodyOf(room, a);
  w.ticket = { kind: 'guard', points: [[Math.round(p.x), Math.round(p.y)]], got: 0, until: w.time + TICKET_LIMIT };
  bodyOf(room, b).x = p.x + 3000;
  play(room, seats, 30);
  const c = join(room, 'c');
  const [late] = c.peer.of('ticket');
  assert.deepEqual([late!.state, late!.kind, late!.got, late!.left], ['step', 'guard', 3, TICKET_LIMIT - 1]);
  // 사람 목록(started)보다 뒤에 온다: 화면이 게임 화면으로 넘어간 뒤라야 그릴 수 있다
  assert.ok(c.peer.msgs.findIndex((m) => m.t === 'roster') < c.peer.msgs.findIndex((m) => m.t === 'ticket'));
  const back = new Peer();
  room.disconnect(b.conn, b.peer.ws, true);
  room.resume(b.conn.key, back.ws);
  assert.deepEqual(back.of('ticket').map((m) => [m.state, m.got]), [['step', 3]]);
  // 끝난 소식은 모두에게 한 번씩
  while (w.ticket) play(room, [a, { conn: b.conn, peer: back }, c], 1);
  for (const peer of [a.peer, back, c.peer]) assert.deepEqual(peer.of('ticket').filter((m) => m.state === 'done').length, 1);
  const d = join(room, 'd');
  assert.equal(d.peer.of('ticket').length, 0);
  for (const s of [a, b, c, d]) room.leave(s.conn);
});

test('티켓: 혼자 하는 판을 멈춘 동안에는 남은 시간이 흐르지 않는다', () => {
  const room = new RoomManager().create('solo')!;
  const a = join(room, 'a');
  play(room, [a], 2);
  const w = room.world;
  w.ticket = { kind: 'deliver', points: [[9000, 0], [9000, 500]], got: 0, until: w.time + 1 };
  room.onPause(a.conn, true);
  play(room, [a], 100);
  assert.ok(w.ticket);
  room.onPause(a.conn, false);
  play(room, [a], 19);
  assert.ok(w.ticket);
  play(room, [a], 2);
  assert.deepEqual([w.ticket, a.peer.of('ticket').map((m) => m.state)], [null, ['fail']]);
  room.leave(a.conn);
});

test('살리기: 연결이 끊긴 사람도 살릴 수 있고, 돌아오면 살아 있는 캐릭터를 이어받아 바로 걷는다', () => {
  const { room, seats } = coop('a', 'b');
  const [a, b] = seats as [Seat, Seat];
  fell(room, b);
  play(room, seats, 5);
  assert.equal(b.peer.snaps.at(-1)!.me.alive, false);
  room.disconnect(b.conn, b.peer.ws, true);
  play(room, [a], raiseNeed(room.world) * 20);
  const p = bodyOf(room, b);
  assert.deepEqual([p.alive, room.world.raised], [true, 1]);
  const back: Seat = { conn: b.conn, peer: new Peer() };
  assert.equal(room.resume(b.conn.key, back.peer.ws), b.conn);
  const x = p.x;
  play(room, [a, back], 10, 1);
  const s = back.peer.snaps.at(-1)!;
  assert.deepEqual([s.me.alive, s.view[0] > x + 10], [true, true]);
  // 그래도 새로 들어오는 사람은 이번 판을 구경한다 (쓰러진 적이 있는 판이다)
  const c = join(room, 'c');
  assert.equal(bodyOf(room, c).body, false);
  for (const q of [a, b, c]) room.leave(q.conn);
});

test('살리기: 나갔다 들어온 사람은 살릴 몸이 없고, 살린 횟수도 되돌아가지 않는다. 한 사람이라도 서 있으면 판이 이어진다', () => {
  const { room, seats } = coop('a', 'b', 'c');
  const [a, b, c] = seats as [Seat, Seat, Seat];
  const w = room.world;
  for (const n of [1, 2]) {
    fell(room, b);
    play(room, seats, raiseNeed(w) * 20);
    assert.equal(w.raised, n);
  }
  const need = raiseNeed(w);
  fell(room, b);
  play(room, seats, 10);
  room.leave(b.conn);
  const again = join(room, 'b');
  assert.deepEqual([bodyOf(room, again).body, raiseNeed(w)], [false, need]);
  play(room, [a, c, again], need * 20 + 20);
  assert.equal(bodyOf(room, again).alive, false, '묘비가 없으니 살아나지 않는다');
  assert.equal(again.peer.snaps.at(-1)!.p.some((row) => row[0] === again.conn.pid), false);
  // 살리던 사람이 끊겨도 서 있는 자리는 그대로라 계속 찬다. 나가면 멈춘다
  fell(room, c);
  room.disconnect(a.conn, a.peer.ws, true);
  play(room, [c, again], 20);
  const lift = bodyOf(room, c).lift;
  assert.ok(lift > 0.9, `${lift}`);
  room.leave(a.conn);
  play(room, [c, again], 3);
  assert.equal(room.world === w, false, '산 사람이 없으니 판이 끝나고 대기실로 돌아갔다');
  assert.equal(c.peer.of('over').length, 1);
  for (const q of [c, again]) room.leave(q.conn);
});

test('살리기: 게이지와 일어남이 스냅샷으로 모두에게 간다 (새 메시지는 없다)', () => {
  const { room, seats } = coop('a', 'b');
  const [a, b] = seats as [Seat, Seat];
  fell(room, b);
  const at = [a.peer.msgs.length, a.peer.snaps.length];
  play(room, seats, raiseNeed(room.world) * 20 + 1);
  assert.equal(a.peer.msgs.length, at[0]);
  for (const { peer } of seats) {
    const seen: number[] = [];
    for (const s of peer.snaps.slice(at[1])) {
      const g = s.p.find((row) => row[0] === b.conn.pid)!;
      if (seen.at(-1) !== g[13]) seen.push(g[13]);
    }
    assert.deepEqual(seen, [1, 2, 3, 4, 5, 6, 7, 0]);
  }
  assert.equal(b.peer.snaps.at(-1)!.me.alive, true);
  for (const q of seats) room.leave(q.conn);
});
