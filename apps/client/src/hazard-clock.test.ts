import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT, HAZARD_KINDS, addPlayer, buildSnapshot, createWorld, decodeSnapshot, encodeSnapshot, setInput, step, type HazardKind, type Snapshot } from '@friday-deploy/shared';
import { AFTER_TICKS, HazardBook, HazardClock, hazardGap, isNextTurn } from './hazard-clock';
import { Predictor } from './predict';
import { Timeline } from './timeline';

/**
 * 붉은 자리의 시계가 내 캐릭터의 자리와 맞는지, 실제 시뮬레이션(서버)과 화면의 계산(재생 버퍼, 예측, 시계)을 지연이 있는 통신으로 이어서 잰다.
 * 서버는 틱 T 에 그 틱의 내 자리로 판정한다. 그러니 화면의 시계가 T 일 때 그려진 내 자리가 서버의 틱 T 의 자리와 같아야 한다: 그 차이(px)를 잰다
 */
interface Net {
  rtt: number;
  /** 한 번 오갈 때마다 더 늦는 정도의 최댓값 (ms) */
  jitter?: number;
}
interface Drawn {
  t: number;
  clock: number;
  x: number;
  y: number;
  /** 재생 시계 (이것으로 그리면 얼마나 어긋나는지 견준다) */
  tick: number;
  mode: string;
}
interface Script {
  /** 이동 입력 */
  want: (t: number) => [number, number];
  /** 월드가 멈춰 있는 동안 (혼자 하는 판의 일시정지) */
  paused?: (t: number) => boolean;
  /** 이때부터 쓰러져 있다 */
  deadAt?: number;
}

function play(net: Net, seconds: number, s: Script): { drawn: Drawn[]; truth: Map<number, [number, number]> } {
  const world = createWorld(5);
  const me = addPlayer(world, 'me');
  const mate = addPlayer(world, 'mate');
  const pred = new Predictor();
  const line = new Timeline();
  const clock = new HazardClock();
  let r = 7;
  const noise = (): number => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * (net.jitter ?? 0);
  const up: { at: number; seq: number; dx: number; dy: number }[] = [];
  const down: { at: number; snap: Snapshot }[] = [];
  const truth = new Map<number, [number, number]>();
  const drawn: Drawn[] = [];
  let [seq, ack, phase, upLast, downLast, nextTick] = [0, 0, 0, 0, 0, 50];
  let sent = { dx: 0, dy: 0, at: -1e9 };
  const FRAME = 1000 / 60;
  for (let t = 0; t < seconds * 1000; t += FRAME) {
    while (nextTick <= t) {
      while (up.length > 0 && up[0]!.at <= nextTick) {
        const m = up.shift()!;
        ack = m.seq;
        phase = Math.max(0, Math.min(255, Math.floor(((m.at - (nextTick - 50)) * 20 * 256) / 1000)));
        setInput(world, me.id, m.dx, m.dy, phase / 256);
      }
      // 이동만 본다: 아무도 다치지 않고, 선택창도 뜨지 않게
      for (const p of [me, mate]) {
        p.hp = 1e9;
        p.offers = null;
      }
      if (s.deadAt !== undefined && nextTick >= s.deadAt) me.alive = false;
      world.paused = s.paused?.(nextTick) ?? false;
      if (!world.paused) step(world, DT);
      truth.set(world.tick, [me.alive ? me.x : me.camX, me.alive ? me.y : me.camY]);
      const snap = buildSnapshot(world, me.id)!;
      snap.ack = ack;
      snap.ackPhase = phase;
      downLast = Math.max(downLast, nextTick + net.rtt / 2 + noise());
      down.push({ at: downLast, snap: decodeSnapshot(encodeSnapshot(snap)) });
      nextTick += 50;
    }
    while (down.length > 0 && down[0]!.at <= t) line.push(down.shift()!.snap, t);
    const newest = line.newest;
    const running = newest !== null && newest.me.alive && !newest.paused;
    if (pred.advance(FRAME / 1000, running)) sent.at = 0;
    const [dx, dy] = s.want(t);
    if (((dx !== sent.dx || dy !== sent.dy) && t - sent.at >= 50) || t - sent.at >= 1000) {
      sent = { dx, dy, at: t };
      pred.onSent(++seq, dx, dy);
      upLast = Math.max(upLast, t + net.rtt / 2 + noise());
      up.push({ at: upLast, seq, dx, dy });
    }
    const sample = line.advance(FRAME);
    if (!sample || !newest) continue;
    const { prev, curr, alpha } = sample;
    const mine = prev.me.alive && curr.me.alive && newest.me.alive;
    const base = mine ? { x: newest.view[0], y: newest.view[1], ack: newest.ack, ackTicks: newest.ackTicks, ackPhase: newest.ackPhase, speed: 65 } : null;
    const [x, y] = pred.place(base, prev.view[0] + (curr.view[0] - prev.view[0]) * alpha, prev.view[1] + (curr.view[1] - prev.view[1]) * alpha, FRAME / 1000, newest.paused);
    const c = clock.step({ predicting: mine && pred.active, lead: pred.leadSeconds, tick: sample.tick, newest: newest.tick, paused: newest.paused }, FRAME / 1000);
    drawn.push({ t, clock: c, x, y, tick: sample.tick, mode: newest.paused ? 'still' : mine ? 'ahead' : 'play' });
  }
  return { drawn, truth };
}

/** 화면의 시계가 가리키는 때의 서버 자리와 그려진 자리의 거리 (px) */
function gaps(run: ReturnType<typeof play>, from: number, at: (d: Drawn) => number = (d) => d.clock): number[] {
  const out: number[] = [];
  for (const d of run.drawn) {
    if (d.t < from) continue;
    const a = run.truth.get(Math.floor(at(d)));
    const b = run.truth.get(Math.ceil(at(d)));
    if (!a || !b) continue;
    const k = at(d) - Math.floor(at(d));
    out.push(Math.hypot(d.x - a[0] - (b[0] - a[0]) * k, d.y - a[1] - (b[1] - a[1]) * k));
  }
  assert.ok(out.length > 100, '잰 것이 너무 적다');
  return out;
}
const max = (v: number[]): number => Math.max(...v);
const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;

const straight = (): [number, number] => [1, 0];
/** 0.4초마다 방향을 바꾼다 (피해 다니는 사람) */
const dodge = (t: number): [number, number] => [[1, 0], [0, 1], [-1, 0], [0, 0], [0, -1], [1, 0]][Math.floor(t / 400) % 6] as [number, number];

test('위험 시계: 왕복 0 · 100 · 250ms 에서 방향을 바꿔 가며 피해도 어긋남이 6px 안이다', () => {
  for (const rtt of [0, 100, 250]) {
    for (const [name, want] of [['곧게', straight], ['피하기', dodge]] as const) {
      const g = gaps(play({ rtt }, 14, { want }), 2000);
      assert.ok(max(g) < 6, `왕복 ${rtt}ms ${name}: 가장 클 때 ${max(g).toFixed(1)}px`);
    }
  }
});

test('위험 시계: 재생 시계로 그리면 왕복 100ms 에서도 6px 를 넘는다 (그래서 재생 시계를 쓰지 않는다)', () => {
  const run = play({ rtt: 100 }, 10, { want: straight });
  assert.ok(mean(gaps(run, 2000, (d) => d.tick)) > 6);
});

test('위험 시계: 흔들리는 망(왕복 100ms + 한쪽마다 0~80ms)에서도 거의 언제나 6px 안이다', () => {
  const g = gaps(play({ rtt: 100, jitter: 80 }, 40, { want: dodge }), 2000).sort((a, b) => a - b);
  assert.ok(g[Math.floor(g.length * 0.95)]! < 6, `95%: ${g[Math.floor(g.length * 0.95)]!.toFixed(1)}px`);
  assert.ok(mean(g) < 3, `평균 ${mean(g).toFixed(1)}px`);
});

test('위험 시계: 월드가 멈추면 서버가 멈춘 틱에 고정되고, 다시 흐르면 이어진다', () => {
  const paused = (t: number): boolean => t > 4000 && t < 7000;
  const run = play({ rtt: 100 }, 11, { want: straight, paused });
  const still = run.drawn.filter((d) => d.t > 5000 && d.t < 7000);
  assert.ok(still.length > 60 && still.every((d) => d.clock === still[0]!.clock && Number.isInteger(d.clock)), '멈춘 틱에 고정');
  assert.ok(max(gaps(run, 7600)) < 6, '이어진 뒤에도 맞는다');
  // 멈추는 순간 앞서 간 만큼 되돌아오되, 한 번에 뛰지 않는다
  for (let i = 1; i < run.drawn.length; i++) assert.ok(Math.abs(run.drawn[i]!.clock - run.drawn[i - 1]!.clock) < 1.5, `${run.drawn[i]!.t.toFixed(0)}ms 에 ${(run.drawn[i]!.clock - run.drawn[i - 1]!.clock).toFixed(2)}틱 뛰었다`);
});

test('위험 시계: 쓰러져 관전하는 동안에는 모두를 그리는 재생 시계와 같다 (보이는 동료의 자리와 맞는다)', () => {
  const run = play({ rtt: 100 }, 10, { want: straight, deadAt: 4000 });
  const after = run.drawn.filter((d) => d.t > 5500);
  assert.ok(after.length > 60 && after.every((d) => d.clock === d.tick));
});

/* ───────────── 장부 ───────────── */

const no = (k: HazardKind): number => HAZARD_KINDS.indexOf(k);
const row = (id: number, over: Partial<Record<'kind' | 'x' | 'y' | 'r' | 'a' | 'len' | 'warn' | 'live' | 'by' | 'age', number>> = {}): Snapshot['d'][number] => [
  id, over.kind ?? no('blast'), over.x ?? 0, over.y ?? 0, over.r ?? 30, over.a ?? 0, over.len ?? 0, 0, over.warn ?? 20, over.live ?? 1, over.by ?? -1, over.age ?? 0,
];
const snap = (tick: number, d: Snapshot['d'] = [], zr: number[] = []): Snapshot => ({ tick, d, zr }) as unknown as Snapshot;

test('구역의 장부: 한 번 온 구역을 끝날 때까지 기억하고, 같은 것이 다시 와도 하나다. 늦게 온 것은 나이로 때를 되짚는다', () => {
  const b = new HazardBook();
  b.push(snap(100, [row(1)]));
  b.push(snap(101, [row(1, { age: 1 }), row(2, { warn: 20, age: 15 })]));
  assert.deepEqual([...b.known.values()].map((h) => [h.id, h.hitAt, h.endAt]), [[1, 120, 121], [2, 106, 107]]);
  b.at(105);
  assert.equal(b.known.size, 2);
});

test('구역의 장부: 화면의 시계와 서버의 틱이 모두 끝을 지나야 버린다 (멈추면 앞서 간 시계가 되돌아온다)', () => {
  const b = new HazardBook();
  b.push(snap(100, [row(1, { warn: 4 })]));
  const end = 105 + AFTER_TICKS;
  b.at(end + 1);
  assert.equal(b.known.size, 1, '서버는 아직 그 틱에 닿지 않았다');
  b.push(snap(end + 1));
  b.at(end - 3);
  assert.equal(b.known.size, 1, '화면의 시계가 되돌아왔다');
  b.at(end + 1);
  assert.equal(b.known.size, 0);
});

test('구역의 장부: 일찍 없어졌다고 온 것은 잠깐 흐려지다 사라지고, 틱이 거꾸로 가면(새 판) 모두 잊는다', () => {
  const b = new HazardBook();
  b.push(snap(100, [row(1), row(2)]));
  b.at(103);
  b.push(snap(104, [], [1, 999]));
  b.at(104);
  assert.ok(b.known.get(1)?.gone !== undefined && b.known.get(2)?.gone === undefined);
  b.at(108);
  assert.deepEqual([...b.known.keys()], [2]);
  b.push(snap(3, [row(7)]));
  assert.deepEqual([...b.known.keys()], [7]);
});

test('구역의 장부: 그려지지 않는 동안(탭이 가려짐)에도 쌓이지 않는다', () => {
  const b = new HazardBook();
  for (let t = 0; t < 4000; t++) b.push(snap(t, [row(t + 1, { warn: 10 })]));
  assert.ok(b.known.size < 100, String(b.known.size));
});

test('다음 차례: 같은 적이 한꺼번에 놓은 것 가운데 늦게 터지는 것. 앞의 것이 터지면 제 차례다', () => {
  const b = new HazardBook();
  b.push(snap(0, [row(1, { by: 5, warn: 14 }), row(2, { by: 5, warn: 30 }), row(3, { by: 6, warn: 30 }), row(4, { warn: 14 }), row(5, { warn: 40 })]));
  const next = (clock: number): number[] => [...b.known.values()].filter((h) => isNextTurn(h, b.known.values(), clock)).map((h) => h.id);
  assert.deepEqual(next(3), [2], '다른 적의 것과 주인 없는 것(장애 알림)은 저마다 제 차례다');
  assert.deepEqual(next(14), []);
});

test('구역까지의 거리: 안이면 0', () => {
  const shape = { kind: 'lane' as const, x: 0, y: 0, r: 10, a: 0, len: 100, ex: 0, born: 0, warn: 0, live: 1 };
  assert.equal(hazardGap(shape, 50, 5), 0);
  assert.equal(hazardGap(shape, 50, 30), 20);
  assert.equal(hazardGap({ ...shape, kind: 'blast', r: 40 }, 100, 0), 60);
});
