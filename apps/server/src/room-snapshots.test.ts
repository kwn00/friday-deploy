/** 방이 연결마다 보내는 스냅샷 (1.1.0: 앞 장과 달라진 것만). 이어지지 않는 때마다 처음부터 다시 보내는지, 멈춘 동안 같은 장면을 쏟아 내지 않는지 */
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { WebSocket } from 'ws';
import { OFFER_TIMEOUT, SnapshotDecoder, buildSnapshot, maxHpOf, type ServerMsg, type Snapshot } from '@friday-deploy/shared';
import { RoomManager, type Conn, type Room } from './room';

// 방은 실제 시간(setInterval, Date)에 맞춰 돈다. 테스트에서는 시계를 직접 넘긴다
mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
const ticks = (n: number): void => {
  for (let i = 0; i < n; i++) mock.timers.tick(50);
};

/** 화면(net.ts)처럼 연결마다 장부를 하나 가지고 차례로 푸는 상대. 풀지 못하면 예외가 나서 그 방이 닫힌다 */
class Peer {
  readyState = 1;
  readonly OPEN = 1;
  bufferedAmount = 0;
  snaps: Snapshot[] = [];
  /** 이진 프레임마다 '처음부터' 표시가 있었는지 (codec.ts: 형식 번호 8비트 바로 뒤의 비트) */
  starts: boolean[] = [];
  msgs: ServerMsg[] = [];
  closed = '';
  private dec = new SnapshotDecoder();
  send(data: string | Uint8Array): void {
    if (typeof data === 'string') return void this.msgs.push(JSON.parse(data) as ServerMsg);
    this.snaps.push(this.dec.decode(data));
    this.starts.push((data[1]! & 0x80) !== 0);
  }
  close(_code: number, reason: string): void {
    this.closed = reason;
    this.readyState = 3;
  }
  terminate(): void {
    this.readyState = 3;
  }
  get ws(): WebSocket {
    return this as unknown as WebSocket;
  }
}

function join(room: Room, name: string): { conn: Conn; peer: Peer } {
  const peer = new Peer();
  return { conn: room.join(peer.ws, `sid-${name}`, name), peer };
}

let seq = 0;
/** 쓰러지지 않게, 입력이 끊긴 것으로 보이지 않게 하면서 n 틱을 돌린다 */
function play(room: Room, conns: Conn[], n: number): void {
  for (let i = 0; i < n; i++) {
    for (const c of conns) {
      const p = room.world.players.get(c.pid)!;
      p.hp = maxHpOf(p);
      p.xpNext = 1e9;
      if (i % 10 === 0) room.onInput(c, ++seq, Math.cos(seq), Math.sin(seq));
    }
    ticks(1);
  }
}

/** 이 연결의 화면이 지금 월드와 같은지: 적과 경험치의 id·자리(1/4 픽셀) */
function assertInStep(room: Room, conn: Conn, peer: Peer, why: string): void {
  assert.equal(peer.closed, '', why);
  const got = peer.snaps.at(-1)!;
  const want = buildSnapshot(room.world, conn.pid)!;
  const at = (v: number): number => Math.round(v * 4) / 4;
  assert.equal(got.tick, want.tick, why);
  assert.deepEqual(got.e.map((e) => [e[0], e[2], e[3]]), want.e.map((e) => [e[0], at(e[2]) + 0, at(e[3]) + 0]), why);
  assert.deepEqual(got.g.map((g) => [g[0], g[1], g[2]]), want.g.map((g) => [g[0], at(g[1]) + 0, at(g[2]) + 0]), why);
}

test('스냅샷: 첫 장만 전체를 담고, 통신이 밀려 건너뛴 뒤에도 화면은 월드와 같다', () => {
  const room = new RoomManager().create('solo')!;
  const { conn, peer } = join(room, 'a');
  play(room, [conn], 200);
  assertInStep(room, conn, peer, '이어서 받는 동안');
  assert.equal(peer.starts.filter(Boolean).length, 1, '처음부터 보낸 것은 첫 장뿐이다');
  // 송신 버퍼가 쌓여 있으면 스냅샷을 건너뛴다. 건너뛴 것은 장부에도 담지 않아야 그다음 장이 맞는다
  const before = peer.snaps.length;
  peer.bufferedAmount = 1e6;
  play(room, [conn], 25);
  assert.equal(peer.snaps.length, before, '건너뛰는 동안에는 보내지 않는다');
  peer.bufferedAmount = 0;
  play(room, [conn], 1);
  assertInStep(room, conn, peer, '건너뛴 뒤');
  play(room, [conn], 40);
  assertInStep(room, conn, peer, '건너뛰고 한참 뒤');
  room.leave(conn);
});

test('스냅샷: 이어받기·일시정지·재개에서는 처음부터 다시 보낸다', () => {
  const room = new RoomManager().create('solo')!;
  const { conn, peer } = join(room, 'a');
  play(room, [conn], 100);
  peer.starts.length = 0;
  room.onPause(conn, true);
  assert.deepEqual([peer.starts, peer.snaps.at(-1)!.paused], [[true], true], '멈춘 순간의 장면을 처음부터 한 장');
  ticks(40);
  assert.equal(peer.starts.length, 1, '멈춰 있는 동안에는 보내지 않는다');
  room.onPause(conn, false);
  play(room, [conn], 3);
  assert.deepEqual([peer.starts, peer.snaps.at(-1)!.paused], [[true, true, false, false], false], '이어 갈 때도 처음부터');
  assertInStep(room, conn, peer, '재개한 뒤');
  // 연결이 끊겼다가 새 연결로 돌아온다: 새 화면은 아무것도 모른다
  room.disconnect(conn, peer.ws, true);
  ticks(20);
  const back = new Peer();
  assert.equal(room.resume(conn.key, back.ws), conn);
  assert.equal(back.starts[0], true, '돌아온 연결의 첫 장');
  room.onPause(conn, false);
  play(room, [conn], 60);
  assertInStep(room, conn, back, '이어받은 뒤');
  room.leave(conn);
});

test('스냅샷(페어): 같은 연결로 다음 판을 해도 지난 판의 것이 남지 않는다', () => {
  const room = new RoomManager().create('coop')!;
  const a = join(room, 'a');
  const b = join(room, 'b');
  room.onStart(a.conn);
  play(room, [a.conn, b.conn], 150);
  for (const { conn, peer } of [a, b]) assertInStep(room, conn, peer, '첫 판');
  assert.ok(a.peer.snaps.at(-1)!.e.length > 0);
  // 둘 다 쓰러져 판이 끝나고 대기실로 돌아간다. 새 월드는 id 와 틱을 처음부터 센다
  for (const c of [a.conn, b.conn]) {
    const p = room.world.players.get(c.pid)!;
    p.revives = 0;
    p.alive = false;
  }
  ticks(2);
  assert.ok(a.peer.msgs.some((m) => m.t === 'over'));
  for (const { peer } of [a, b]) peer.starts.length = 0;
  room.onStart(a.conn);
  play(room, [a.conn, b.conn], 80);
  for (const { conn, peer } of [a, b]) {
    assert.deepEqual([peer.starts[0], peer.starts.filter(Boolean).length], [true, 1], '새 판의 첫 장만 처음부터');
    assertInStep(room, conn, peer, '다음 판');
  }
  room.leave(a.conn);
  room.leave(b.conn);
});

test('스냅샷(혼자): 레벨업을 고르는 동안에는 멈춘 장면을 바로 한 번, 그 뒤로는 1초에 한 장만 보낸다', () => {
  const room = new RoomManager().create('solo')!;
  const { conn, peer } = join(room, 'a');
  play(room, [conn], 40);
  const p = room.world.players.get(conn.pid)!;
  // 두 번 이어서 레벨업한다
  p.xpNext = 1;
  p.xp = 1e4;
  room.world.gems.push({ id: room.world.nextId++, x: p.x, y: p.y, v: 1 });
  peer.snaps.length = 0;
  ticks(2);
  assert.ok(p.offers, '선택지가 떴다');
  // 레벨업이 난 틱의 장면(움직이는 중), 바로 다음 틱에 같은 틱의 멈춘 장면. 화면은 이 표시로 마지막 장면까지 재생한다 (timeline.ts)
  assert.deepEqual(peer.snaps.map((s) => s.paused), [false, true]);
  assert.equal(peer.snaps[0]!.tick, peer.snaps[1]!.tick);
  // 화면은 1.5초 동안 아무것도 오지 않으면 입력을 보내지 않는다 (net.ts 의 QUIET_MS): 아주 끊지는 않는다
  for (let sec = 1; sec <= 3; sec++) {
    room.onInput(conn, ++seq, 0, 0);
    ticks(20);
    assert.equal(peer.snaps.length, 2 + sec, `${sec}초`);
    assert.equal(peer.snaps.at(-1)!.ack, seq, '그 장에 마지막 입력 번호가 실린다');
  }
  // 하나를 고르면 다음 선택지가 이어진다: 여전히 멈춰 있지만, 고른 것이 바로 보이게 다음 틱에 한 장
  const level = peer.snaps.at(-1)!.me.level;
  assert.equal(room.onPick(conn, 0), true);
  assert.ok(p.offers, '다음 선택지');
  ticks(1);
  assert.equal(peer.snaps.length, 6);
  assert.ok(peer.snaps.at(-1)!.paused && peer.snaps.at(-1)!.me.level > level && Object.keys(peer.snaps.at(-1)!.me.up).length > 0);
  ticks(10);
  assert.equal(peer.snaps.length, 6, '그 뒤로는 다시 드물게');
  // 고르지 않아 서버가 대신 골라도 마찬가지다
  p.xp = 0;
  for (let sec = 0; sec < OFFER_TIMEOUT; sec++) {
    room.onInput(conn, ++seq, 0, 0); // 화면을 보고 있으면 가만히 있어도 1초에 한 번은 입력이 온다
    ticks(20);
  }
  assert.equal(p.offers, null);
  const moving = peer.snaps.slice(-3);
  assert.deepEqual(moving.map((s) => s.paused), [false, false, false]);
  assert.deepEqual([moving[1]!.tick - moving[0]!.tick, moving[2]!.tick - moving[1]!.tick], [1, 1], '다시 움직이면 틱마다');
  assertInStep(room, conn, peer, '고른 뒤');
  room.leave(conn);
});

test('스냅샷(페어): 한 사람만 고르는 동안에는 월드가 계속 돌아 틱마다 보낸다', () => {
  const room = new RoomManager().create('coop')!;
  const a = join(room, 'a');
  const b = join(room, 'b');
  room.onStart(a.conn);
  play(room, [a.conn, b.conn], 40);
  const p = room.world.players.get(a.conn.pid)!;
  p.xpNext = 1;
  room.world.gems.push({ id: room.world.nextId++, x: p.x, y: p.y, v: 2 });
  ticks(1);
  assert.ok(p.offers);
  for (const { peer } of [a, b]) peer.snaps.length = 0;
  ticks(10);
  for (const { peer } of [a, b]) assert.deepEqual([peer.snaps.length, peer.snaps.some((s) => s.paused)], [10, false]);
  room.leave(a.conn);
  room.leave(b.conn);
});
