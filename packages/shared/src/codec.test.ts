/** 앞 장과 달라진 것만 보내는 스냅샷 (1.1.0). 한 장짜리 왕복과 손상된 데이터는 shared.test.ts 에 있다 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ADR_IDS,
  CHARACTER_IDS,
  DT,
  ENEMY_IDS,
  FIELD_ITEM_KINDS,
  HAZARD_KINDS,
  MAX_GEMS,
  MAX_HAZARDS,
  STAGE_IDS,
  STARTER_WEAPONS,
  SnapshotDecoder,
  SnapshotEncoder,
  UPGRADES,
  UPGRADE_IDS,
  WEAPON_IDS,
  addHazard,
  addPlayer,
  buildSnapshot,
  createWorld,
  decodeSnapshot,
  encodeSnapshot,
  hazardOf,
  maxHpOf,
  pickOffer,
  removePlayer,
  setInput,
  sfc32,
  step,
  type FieldItemKind,
  type Snapshot,
  type World,
} from './index';

const quarter = (v: number): number => Math.round(v * 4) / 4;
const tenth = (v: number): number => Math.round(v * 10) / 10 + 0; // + 0: -0 과 0 을 다르게 보지 않는다
/** 목록마다: 자리가 줄의 몇 번째 칸부터인지, 그 자리를 어떤 격자로 반올림해서 보내는지. 나머지 칸은 그대로 간다 */
const LISTS = [
  ['p', 1, tenth],
  ['e', 2, quarter],
  ['s', 2, quarter],
  ['g', 1, quarter],
  ['h', 1, Math.round],
  ['i', 2, tenth],
] as const;

/** 풀어 낸 것이 원래 스냅샷과 같은지: 자리는 고정된 격자로 반올림한 값과 정확히(오차가 쌓이지 않는다), 나머지는 그대로, 목록의 순서까지 */
function assertSame(s: Snapshot, back: Snapshot, why: string): void {
  const at = `${why}, 틱 ${s.tick}`;
  assert.deepEqual(
    [back.tick, back.time, back.paused, back.view[0], back.view[1], back.ack, back.ackTicks, back.ackPhase],
    [s.tick, s.time, s.paused, tenth(s.view[0]), tenth(s.view[1]), s.ack, s.ackTicks, s.ackPhase],
    at,
  );
  assert.deepEqual(back.me, s.me, at);
  assert.deepEqual([back.zr, back.k, back.b], [s.zr, s.k, s.b], at);
  // 수만 장, 수백만 줄을 견주므로 다를 때만 문구를 만든다
  for (const [list, xy, round] of LISTS) {
    const want: readonly (readonly number[])[] = s[list];
    const got: readonly (readonly number[])[] = back[list];
    assert.equal(got.length, want.length, list);
    for (let i = 0; i < want.length; i++) {
      for (let c = 0; c < want[i]!.length; c++) {
        const v = c === xy || c === xy + 1 ? round(want[i]![c]!) : want[i]![c]!;
        if (got[i]![c] !== v) assert.fail(`${at}: ${list}[${i}][${c}] ${got[i]![c]}, 원래 ${want[i]![c]} (${want[i]})`);
      }
    }
  }
  assert.equal(back.z.length, s.z.length, at);
  s.z.forEach((row, n) => {
    const got = back.z[n]!;
    assert.ok(Math.abs(got[2] - row[2]) <= 1 / 32 + 1e-6 && Math.abs(got[3] - row[3]) <= 1 / 32 + 1e-6, `${at} 영역 ${row} ${got}`);
    assert.deepEqual([got[0], got[1], ...got.slice(4)], [row[0], row[1], ...row.slice(4)], at);
  });
  // 적의 예고 공격: 자리는 1/8 픽셀, 나머지(크기·방향·시간·시전자·나이)는 그대로
  assert.equal(back.d.length, s.d.length, at);
  s.d.forEach((row, n) => {
    const got = back.d[n]!;
    assert.ok(Math.abs(got[2] - row[2]) <= 1 / 16 + 1e-6 && Math.abs(got[3] - row[3]) <= 1 / 16 + 1e-6, `${at} 예고 공격 ${row} ${got}`);
    assert.deepEqual([got[0], got[1], ...got.slice(4)], [row[0], row[1], ...row.slice(4)], at);
  });
}

test('codec: 달라진 것만 보내도 매 장 원래 스냅샷과 같다 (임의의 판: 레벨업·상자·자석·데려온 적·합류·끊김·새 판·건너뛴 장)', () => {
  const seen = new Map<string, number>();
  const hit = (what: string, n = 1): void => void seen.set(what, (seen.get(what) ?? 0) + n);
  for (let seed = 1; seed <= 6; seed++) {
    const rnd = sfc32(seed * 131 + 7);
    const chance = (p: number): boolean => rnd() < p;
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)]!;
    type View = { pid: number; enc: SnapshotEncoder; dec: SnapshotDecoder; zone: number; seen: Set<number>; ack: number; phase: number };
    let views: View[] = [];
    let w!: World;
    const join = (spectator: boolean, old?: View): void => {
      const p = addPlayer(w, 'p', spectator, pick(STARTER_WEAPONS), pick(CHARACTER_IDS));
      views.push({ pid: p.id, enc: old?.enc ?? new SnapshotEncoder(), dec: old?.dec ?? new SnapshotDecoder(), zone: -1, seen: new Set(), ack: 0, phase: 0 });
    };
    /** 새 판. 같은 연결로 이어서 하면(페어 방) 장부는 연결에 그대로 남아 있고 보내는 쪽만 reset 한다 (room.ts 의 resetToLobby) */
    const start = (minute: number, players: number): void => {
      const old = views;
      views = [];
      w = createWorld(seed * 1000 + Math.floor(rnd() * 1000));
      w.stage = STAGE_IDS[seed % STAGE_IDS.length]!;
      for (let i = 0; i < players; i++) {
        old[i]?.enc.reset();
        join(false, old[i]);
      }
      w.tick = minute * 1200;
      w.time = minute * 60;
      w.wave = minute - 1;
      const far = seed % 3 === 0 ? 150_000 : 0;
      for (const p of w.players.values()) {
        p.x += far;
        p.y -= far;
        for (let k = 0; k < 6 && minute > 0; k++) {
          const u = pick(UPGRADE_IDS);
          p.up[u] = 1 + Math.floor(rnd() * UPGRADES[u].max);
        }
      }
    };
    start([0, 5, 12, 20, 28, 29][seed - 1]!, 1 + (seed % 4));
    for (let t = 0; t < 420; t++) {
      if (t === 300) start(3, views.length);
      for (const p of [...w.players.values()]) {
        if (p.offers && chance(0.2)) pickOffer(w, p.id, 0);
        const v = views.find((x) => x.pid === p.id)!;
        if (chance(0.1)) {
          const a = rnd() * 7;
          setInput(w, p.id, Math.cos(a), Math.sin(a), rnd());
          v.ack++;
          v.phase = Math.floor(rnd() * 256);
        }
        p.hp = maxHpOf(p);
        if (chance(0.002) && views.length > 1 && p.alive) p.hp = 0.01; // 쓰러져서 관전으로 넘어간다
        if (chance(0.003)) p.x += 700; // 멀어진 적을 다시 데려온다
        if (chance(0.01)) {
          const kind: FieldItemKind = pick(FIELD_ITEM_KINDS);
          w.items.push({ id: w.nextId++, kind, x: p.x + 9, y: p.y, ttl: 30, ...(kind === 'chest' ? { chest: [0, 0.1, 0.2, 1] } : {}) } as World['items'][number]);
        }
        if (chance(0.004)) p.up[pick(WEAPON_IDS)] = 1;
        // 1.2.0: 고른 결정, 살리기 게이지, 적의 예고 공격 (아직 판에서 저절로 나오지 않는 것도 형식은 지나가야 한다)
        if (chance(0.01) && p.adr.length < 4) p.adr.push(pick(ADR_IDS.filter((id) => !p.adr.includes(id))));
        if (chance(0.002) && views.length > 1 && p.alive) {
          p.alive = false;
          p.hp = 0;
        }
        if (!p.alive && p.body) p.lift = chance(0.1) ? rnd() * 3 : p.lift;
        if (chance(0.15)) {
          const e = chance(0.7) ? pick(w.enemies) : undefined;
          // 멀리 있는 것도 놓는다: 가까워졌을 때 보내야 한다
          const at = (): number => (rnd() - 0.5) * (chance(0.2) ? 1800 : 500);
          addHazard(w, { kind: pick(HAZARD_KINDS), x: p.x + at(), y: p.y + at(), r: 4 + Math.floor(rnd() * 90), a: Math.floor(rnd() * 256), len: Math.floor(rnd() * 400), ex: Math.floor(rnd() * 256) - 128, warn: Math.floor(rnd() * 60), live: 1 + Math.floor(rnd() * 100), power: 10, by: e?.id, from: e?.type });
        }
        if (w.hazards.length > 0 && chance(0.02)) w.gone.push({ id: w.hazards.shift()!.id, tick: w.tick + 1 });
      }
      if (t % 300 === 150) {
        const p = pick([...w.players.values()]);
        for (let k = 0; k < 120 && w.gems.length < MAX_GEMS; k++) w.gems.push({ id: w.nextId++, x: p.x + (rnd() - 0.5) * 500, y: p.y + (rnd() - 0.5) * 500, v: pick([1, 5, 30]) });
        w.gems[0]!.v += 20; // 놓여 있던 것의 색 단계가 바뀐다
      }
      if (chance(0.001)) w.enemies = [];
      if (chance(0.002) && views.length < 4) join(chance(0.5));
      if (chance(0.001) && views.length > 1) removePlayer(w, views.pop()!.pid);
      step(w, DT);
      w.events.length = 0;
      if (w.over) start(8, views.length);
      if (w.paused) hit('멈춘 틱');
      for (const v of views) {
        // 통신이 밀려 건너뛴 장: 만들지도 않는다. 그다음 장이 그동안 달라진 것을 모두 담는다
        if (chance(0.03)) {
          hit('건너뛴 장');
          continue;
        }
        if (chance(0.002)) {
          v.enc.reset();
          v.dec = new SnapshotDecoder();
          v.zone = -1;
          v.seen.clear();
          hit('이어받기');
        }
        const s = buildSnapshot(w, v.pid, v.zone, v.seen)!;
        v.zone = w.tick;
        for (const d of s.d) v.seen.add(d[0]);
        s.ack = v.ack;
        s.ackPhase = v.phase;
        assertSame(s, v.dec.decode(v.enc.encode(s)), `씨앗 ${seed}`);
        hit('장');
        hit('맞은 적', s.e.filter((e) => e[4]).length);
        hit('언 적', s.e.filter((e) => e[5]).length);
        hit('보스', s.b.length);
        hit('투사체', s.s.length);
        hit('영역', s.z.length);
        hit('쓰러진 적', s.k.length);
        hit('예고 공격', s.d.length);
        hit('주인 없는 예고 공격', s.d.filter((d) => d[10] < 0).length);
        hit('늦게 보낸 예고 공격', s.d.filter((d) => d[11] > 5).length);
        hit('결정', s.me.adr.length);
        hit('살리기 게이지', s.p.filter((p) => p[13] > 0).length);
        hit('회복·필드 아이템', s.h.length + s.i.length);
        if (!s.me.alive) hit('관전');
      }
    }
  }
  // 위의 판들이 실제로 여러 가지를 지나갔는지 (조용히 비어 있는 시험이 되지 않게)
  for (const what of ['장', '멈춘 틱', '건너뛴 장', '이어받기', '맞은 적', '언 적', '보스', '투사체', '영역', '쓰러진 적', '회복·필드 아이템', '관전', '예고 공격', '주인 없는 예고 공격', '늦게 보낸 예고 공격', '결정', '살리기 게이지']) {
    assert.ok((seen.get(what) ?? 0) >= 5, `${what}: ${seen.get(what) ?? 0}`);
  }
});

test('codec: 판의 규칙과 상관없이 아무렇게나 만든 장을 이어 보내도 같다 (아주 먼 자리, 뒤섞인 차례, 튀는 시점, 죽었다 일어남, 목록의 상한)', () => {
  const seen = new Set<string>();
  for (let seed = 0; seed < 10; seed++) {
    const r = sfc32(seed * 7919 + 3);
    const ch = (p: number): boolean => r() < p;
    const int = (a: number, b: number): number => a + Math.floor(r() * (b - a + 1));
    const about = (o: number, d: number): number => o + (r() * 2 - 1) * d;
    const enc = new SnapshotEncoder();
    const dec = new SnapshotDecoder();
    const far = [0, 1e3, 1e5, 3e6][seed % 4]!;
    const cap = seed % 5 === 0 ? 60 : 8;
    let [x, y, tick, next, alive] = [about(0, far), about(0, far), int(0, 36_000), int(5, 1e6), true];
    const me: Snapshot['me'] = { id: 1, hp: 100, maxHp: 100, xp: 0, xpNext: 6, level: 1, kills: 0, alive, revives: 0, overtimePay: 0, up: {}, adr: [] };
    let e: Snapshot['e'] = [];
    let s: Snapshot['s'] = [];
    let g: Snapshot['g'] = [];
    const p: Snapshot['p'] = [1, 2, 3].map((id) => [id, tenth(about(x, 3000)), tenth(about(y, 3000)), 1, 1, 50, 3, 0, 60, 25, 0, 2, 0, 0]);
    /** 몇 개를 빼고, 끼워 넣고, 가끔 차례를 바꾸거나 한꺼번에 비운다 */
    const churn = <T extends number[]>(list: T[], max: number, make: () => T): T[] => {
      const out = ch(0.01) ? [] : list.filter(() => !ch(0.02));
      if (out.length > 3 && ch(0.05)) {
        seen.add('차례');
        out.splice(int(0, out.length - 1), 0, ...out.splice(int(0, out.length - 1), 1));
      }
      for (let n = int(0, cap); n > 0 && out.length < max; n--) out.splice(ch(0.1) ? int(0, out.length) : out.length, 0, make());
      return out;
    };
    for (let f = 0; f < 150; f++) {
      const still = ch(0.15);
      if (!still) {
        tick += ch(0.05) ? int(2, 400) : 1;
        [x, y] = ch(0.01) ? [about(x, 9000), about(y, 300)] : [about(x, 4), about(y, 4)];
      }
      if (ch(0.02)) {
        alive = !alive;
        seen.add(alive ? '일어남' : '쓰러짐');
      }
      e = churn(e, 500, () => [next++, int(0, ENEMY_IDS.length - 1), about(x, 420), about(y, 420), 0, 0, 0, 0]);
      s = churn(s, 320, () => [next++, int(0, 9), about(x, 420), about(y, 420), int(0, 1)]);
      g = churn(g, MAX_GEMS, () => [next++, about(x, 304), about(y, 304), int(0, 2)]);
      if (!still) {
        for (const list of [e, s]) for (const row of list) [row[2], row[3]] = [about(row[2], 3), about(row[3], 3)];
        if (e.length > 0 && ch(0.1)) {
          e[0]![2] = about(x, 9000); // 전면 장애처럼 멀리 있는 것
          seen.add('먼 적');
        }
        for (const row of g) if (ch(0.05)) row[1] = about(row[1], 9);
      }
      for (const row of e) {
        const hurt = ch(0.2);
        [row[4], row[5], row[6], row[7]] = [hurt ? 1 : 0, ch(0.02) ? 1 - row[5] : row[5], hurt ? int(1, 99_999) : 0, hurt ? int(0, 1) : 0];
      }
      for (const row of p) {
        [row[1], row[2]] = row[0] === 1 && alive ? [tenth(x), tenth(y)] : [tenth(about(row[1], 3)), tenth(about(row[2], 3))];
        if (ch(0.05)) row[4] = 1 - row[4];
        if (ch(0.05)) row[13] = int(0, 7);
      }
      if (ch(0.05) && me.adr.length < 7) me.adr = [...me.adr, ADR_IDS[int(0, ADR_IDS.length - 1)]!];
      const some = (chance: number, most: number): undefined[] => Array.from({ length: !still && ch(chance) ? int(1, most) : 0 }, () => undefined);
      const snap: Snapshot = structuredClone({
        t: 'snap', tick, time: Math.round(tick * DT * 10) / 10, paused: still, view: [tenth(x), tenth(y)], ack: f, ackTicks: int(0, 255), ackPhase: int(0, 255),
        me: { ...me, alive, hp: int(0, 400), kills: f }, p, e, s, g, h: [], i: [[7, int(0, FIELD_ITEM_KINDS.length - 1), tenth(about(x, 9000)), 5, int(0, 1)]],
        z: some(0.2, 6).map(() => [next++, 1, tenth(about(x, 700)), tenth(about(y, 700)), int(0, 900), int(0, 255), int(0, 255), 0]),
        zr: some(0.1, 9).map(() => int(1, next)),
        d: some(0.2, ch(0.1) ? MAX_HAZARDS : 7).map(() => [next++, int(0, HAZARD_KINDS.length - 1), about(x, 1000), about(y, 1000), int(0, 400), int(0, 255), int(0, 900), int(-128, 127), int(0, 400), int(1, 2000), ch(0.3) ? -1 : int(0, next - 1), int(0, 2400)]),
        k: some(0.3, 30).map(() => [int(1, next), int(0, 99_999), int(0, 1)]),
        b: e.slice(0, 2).map((row) => [row[0], int(1, 100)]),
      });
      if (ch(0.02)) continue; // 건너뛴 장
      if (ch(0.01)) enc.reset();
      assertSame(snap, dec.decode(enc.encode(snap)), `아무렇게나 ${seed}`);
    }
  }
  assert.deepEqual([...seen].sort(), ['먼 적', '쓰러짐', '일어남', '차례'].sort());
});

/** 15분쯤의 판: 적이 몰려 있고 경험치가 깔려 있다 */
function busy(seed: number): { w: World; pid: number } {
  const w = createWorld(seed);
  const p = addPlayer(w, 'a');
  p.up = { console_log: 4, coffee: 2 };
  p.xpNext = 1e9;
  p.joined = Infinity; // 결정(1.2.0)을 묻지 않는다: 창이 떠서 멈추지 않게
  w.itemCd = w.magnetCd = 1e9;
  w.tick = 14 * 1200;
  w.time = 14 * 60;
  w.wave = 13;
  const rnd = sfc32(seed);
  for (let i = 0; i < 200; i++) w.gems.push({ id: w.nextId++, x: (rnd() - 0.5) * 500, y: (rnd() - 0.5) * 500, v: 1 });
  for (let i = 0; i < 400; i++) {
    p.hp = maxHpOf(p);
    step(w, DT);
  }
  return { w, pid: p.id };
}

test('codec: 이어지는 장은 처음부터 보내는 장의 6분의 1보다 작고, 멈춘 장면은 거의 비어 있다 (전송량이 다시 늘지 않게)', () => {
  const { w, pid } = busy(5);
  const p = w.players.get(pid)!;
  const enc = new SnapshotEncoder();
  let full = 0;
  let sent = 0;
  let zone = -1;
  // 방(room.ts)처럼 예고 공격은 한 번씩만 보낸다
  const seen = new Set<number>();
  const shot = (): Snapshot => {
    const s = buildSnapshot(w, pid, zone, seen)!;
    for (const row of s.d) seen.add(row[0]);
    return s;
  };
  enc.encode(shot());
  for (let i = 0; i < 400; i++) {
    p.hp = maxHpOf(p);
    setInput(w, pid, Math.cos(i / 60), Math.sin(i / 60));
    step(w, DT);
    const s = shot();
    zone = w.tick;
    full += encodeSnapshot(s).length;
    sent += enc.encode(s).length;
  }
  const s = shot();
  assert.ok(s.e.length > 60 && s.g.length > 60, `적 ${s.e.length}, 경험치 ${s.g.length}`);
  assert.ok(sent < full / 6, `이어지는 장 ${sent} / 처음부터 ${full} = ${((sent / full) * 100).toFixed(0)}%`);
  // 월드가 멈추면 적 한 마리에 2비트만 든다 (자리의 차이 0, 0)
  const still = enc.encode({ ...s, paused: true, e: s.e.map((e) => [e[0], e[1], e[2], e[3], 0, e[5], 0, 0]), k: [] });
  assert.ok(still.length <= 12 + s.e.length / 4 + s.s.length, `멈춘 장면 ${still.length}바이트`);
});

test('codec: 한 장이라도 빠지면 그 뒤는 풀지 않고, 처음부터 다시 받으면 이어진다', () => {
  const { w, pid } = busy(6);
  const p = w.players.get(pid)!;
  const enc = new SnapshotEncoder();
  const next = (): Snapshot => {
    p.hp = maxHpOf(p);
    step(w, DT);
    return buildSnapshot(w, pid)!;
  };
  // 처음 장을 받지 못했으면 아무것도 풀 수 없다
  enc.encode(next());
  const orphan = new SnapshotDecoder();
  assert.throws(() => orphan.decode(enc.encode(next())), RangeError);

  enc.reset();
  const dec = new SnapshotDecoder();
  for (let i = 0; i < 5; i++) dec.decode(enc.encode(next()));
  enc.encode(next()); // 이 장은 도중에 사라졌다
  assert.throws(() => dec.decode(enc.encode(next())), RangeError, '장부가 다르다는 것을 안다');
  for (let i = 0; i < 3; i++) assert.throws(() => dec.decode(enc.encode(next())), RangeError);
  // 풀다가 만 장부로 이어서 풀지 않는다: 끝에 엉뚱한 바이트가 붙은 장 하나 때문에 그만뒀으면, 그 뒤의 멀쩡한 장도 풀지 않는다
  enc.reset();
  dec.decode(enc.encode(next()));
  const long = enc.encode(next());
  assert.throws(() => dec.decode(new Uint8Array([...long, 0])), RangeError);
  assert.throws(() => dec.decode(enc.encode(next())), RangeError);
  // 다시 연결하면 서버가 처음부터 보낸다 (room.ts 의 resume)
  enc.reset();
  for (let i = 0; i < 5; i++) {
    const s = next();
    assertSame(s, dec.decode(enc.encode(s)), '다시 받은 뒤');
  }
});

test('codec: 이어지는 장이 손상돼도 예외로 끝난다 (멈추거나 거대한 배열을 만들지 않는다)', () => {
  const { w, pid } = busy(7);
  const p = w.players.get(pid)!;
  const enc = new SnapshotEncoder();
  const first = enc.encode(buildSnapshot(w, pid)!);
  p.hp = maxHpOf(p);
  step(w, DT);
  const second = enc.encode(buildSnapshot(w, pid)!);
  const rnd = sfc32(77);
  let refused = 0;
  for (let i = 0; i < 1500; i++) {
    const bad = second.slice();
    for (let k = 0; k < 1 + Math.floor(rnd() * 3); k++) bad[Math.floor(rnd() * bad.length)] = Math.floor(rnd() * 256);
    const dec = new SnapshotDecoder();
    dec.decode(first);
    try {
      const s = dec.decode(bad);
      assert.ok(s.e.length <= 4096 && s.g.length <= 4096 && s.s.length <= 4096);
    } catch (err) {
      assert.ok(err instanceof RangeError, String(err));
      refused++;
    }
  }
  assert.ok(refused > 1300, `${refused} / 1500`);
});

test('codec: 모르는 종류 번호가 들어 있으면 그 장은 풀지 않는다', () => {
  const { w, pid } = busy(8);
  const s = buildSnapshot(w, pid)!;
  assert.doesNotThrow(() => decodeSnapshot(encodeSnapshot(s)));
  const bad: Partial<Snapshot>[] = [
    { e: [[1, 63, s.view[0], s.view[1], 0, 0, 0, 0]] },
    { z: [[1, 0x7f, s.view[0], s.view[1], 10, 0, 5, 0]] },
    { i: [[1, 0x7f, 0, 0, 0]] },
    { d: [[1, 15, s.view[0], s.view[1], 10, 0, 0, 0, 20, 1, -1, 0]] },
    { me: { ...s.me, adr: ['nope' as never] } },
  ];
  for (const change of bad) assert.throws(() => decodeSnapshot(encodeSnapshot({ ...s, ...change })), RangeError, JSON.stringify(change));
});

test('codec: 다른 것은 그대로이고 값 하나만 바뀌어도 그대로 간다 (바뀐 것만 보내므로, 바뀐 줄 모르면 옛 값이 화면에 남는다)', () => {
  const { w, pid } = busy(9);
  const raw = buildSnapshot(w, pid)!;
  const [x, y] = raw.view;
  // 목록마다 하나씩만 두어, 자리(순서)가 그대로인 채 값만 바뀌는 경우를 본다
  let s: Snapshot = {
    ...raw,
    p: [[raw.me.id, x, y, 1, 1, 90, 0, 0, 0, 0, 0, 0, 0, 0], [raw.me.id + 1, x + 900, y, 1, 1, 90, 0, 0, 0, 0, 0, 0, 0, 0]],
    e: [[50, 3, x + 20, y, 0, 0, 0, 0]],
    b: [[50, 80]],
    s: [[60, 2, x + 30, y, 0]],
    g: [[70, x + 40, y, 0]],
    h: [[80, 10, 20]],
    i: [[90, 1, 300, 400, 0]],
    z: [],
    zr: [],
    d: [],
    k: [],
  };
  const enc = new SnapshotEncoder();
  const dec = new SnapshotDecoder();
  assertSame(s, dec.decode(enc.encode(s)), '처음');
  const change = (what: string, next: Partial<Snapshot>): void => {
    s = { ...s, tick: s.tick + 1, time: Math.round((s.tick + 1) * DT * 10) / 10, ...next };
    assertSame(s, dec.decode(enc.encode(s)), what);
  };
  for (const key of ['hp', 'maxHp', 'xp', 'xpNext', 'level', 'kills', 'revives', 'overtimePay'] as const) change(key, { me: { ...s.me, [key]: s.me[key] + 1 } });
  change('강화 단계', { me: { ...s.me, up: { console_log: 5, coffee: 2 } } });
  change('새 강화', { me: { ...s.me, up: { console_log: 5, coffee: 2, [UPGRADE_IDS[UPGRADE_IDS.length - 1]!]: 1 } } });
  change('없어진 강화', { me: { ...s.me, up: { coffee: 2 } } });
  change('첫 결정', { me: { ...s.me, adr: ['yolo'] } });
  change('다음 결정', { me: { ...s.me, adr: ['yolo', 'micro'] } });
  change('결정의 차례', { me: { ...s.me, adr: ['micro', 'yolo'] } });
  change('입력 번호', { ack: s.ack + 1 });
  change('입력으로 움직인 틱', { ackTicks: 200 });
  change('입력이 도착한 때', { ackPhase: 77 });
  change('멈춤', { paused: !s.paused });
  /** 목록 list 의 첫 줄에서 c 번째 칸만 v 로 */
  const cell = (list: 'p' | 'e' | 'b' | 's' | 'g' | 'h' | 'i', c: number, v: number, n = 0): void =>
    change(`${list}[${n}][${c}] = ${v}`, { [list]: s[list].map((row, i) => (i === n ? row.map((old, k) => (k === c ? v : old)) : row)) });
  for (const n of [0, 1]) for (const [c, v] of [[3, -1], [4, 0], [5, 40], [6, 5], [7, 1], [8, 60], [9, 25], [10, 33], [11, 3], [12, 1], [13, 5], [13, 0]] as const) cell('p', c, v, n);
  cell('p', 1, x + 950.3, 1);
  cell('p', 2, y - 70, 1);
  for (const [c, v] of [[1, 5], [2, x + 21.5], [3, y - 300], [5, 1], [5, 0]] as const) cell('e', c, v);
  change('맞은 적', { e: [[50, 5, x + 22, y, 1, 0, 123, 1]] });
  change('맞지 않은 적', { e: [[50, 5, x + 22, y, 0, 0, 0, 0]] });
  cell('b', 1, 79);
  for (const [c, v] of [[1, 3], [2, x + 45], [3, y + 9], [4, 1]] as const) cell('s', c, v);
  for (const [c, v] of [[1, x + 41], [2, y + 3], [3, 2]] as const) cell('g', c, v);
  for (const [c, v] of [[1, 11], [2, -21]] as const) cell('h', c, v);
  for (const [c, v] of [[1, 3], [2, 301], [3, 399.5], [4, 1]] as const) cell('i', c, v);
  change('한 번만 오는 것', { z: [[95, 3, x + 5, y - 7, 40, 128, 12, 1]], zr: [44, 12], k: [[50, 9, 1], [12, 300, 0]], d: [[96, 1, x + 5, y - 700.25, 14, 200, 340, 0, 21, 4, 50, 0], [97, 4, x, y, 7, 3, 190, -127, 18, 90, -1, 33]] });
  change('다시 빈 목록', { z: [], zr: [], d: [], k: [], e: [], b: [], s: [], g: [], h: [], i: [] });
  change('쓰러져 관전으로', { me: { ...s.me, alive: false }, view: [x + 3, y] });
  change('시점이 멀리 옮겨 감', { view: [x + 5000, y - 5000] });
});

test('codec: 예고 공격 하나는 13바이트쯤이고, 푼 것으로 같은 모양을 만든다', () => {
  const { w, pid } = busy(10);
  const p = w.players.get(pid)!;
  const plain = buildSnapshot(w, pid)!;
  const e = w.enemies[0]!;
  /** 종류마다 실제로 쓰는 만큼: [길이, 추가 값, 때리는 틱 수] */
  const use = { blast: [0, 0, 1], lane: [260, 0, 6], wave: [240, 3, 48], ball: [230, 0, 58], sweep: [190, -127, 90], pool: [0, 0, 100] } as const;
  for (let i = 0; w.hazards.length < MAX_HAZARDS; i++) {
    const kind = HAZARD_KINDS[i % HAZARD_KINDS.length]!;
    const [len, ex, live] = use[kind];
    addHazard(w, { kind, x: p.x + i * 3.3 - 130, y: p.y - i * 2.7 + 90, r: 11, a: (i * 37) % 256, len, ex, warn: 24, live, power: 12, by: e.id, from: ENEMY_IDS[0] });
  }
  assert.equal(addHazard(w, { kind: 'blast', x: 0, y: 0, r: 1, warn: 1, live: 1, power: 1 }), null, `${MAX_HAZARDS}개까지만`);
  const s = buildSnapshot(w, pid)!;
  assert.equal(s.d.length, MAX_HAZARDS);
  const each = (encodeSnapshot(s).length - encodeSnapshot(plain).length) / MAX_HAZARDS;
  assert.ok(each <= 14, `하나에 ${each.toFixed(1)}바이트`);
  const back = decodeSnapshot(encodeSnapshot(s));
  back.d.forEach((row, i) => {
    const h = w.hazards[i]!;
    const got = hazardOf(row, back.tick)!;
    assert.deepEqual([got.id, got.kind, got.r, got.a, got.len, got.ex, got.born, got.warn, got.live, got.by], [h.id, h.kind, h.r, h.a, h.len, h.ex, h.born, h.warn, h.live, h.by]);
  });
  assert.equal(hazardOf([1, 15, 0, 0, 1, 0, 0, 0, 1, 1, -1, 0], 5), null, '모르는 종류');
});
