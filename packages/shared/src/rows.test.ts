/** 서버 CPU 를 위한 세 가지 (1.2.0): 스냅샷의 줄을 사람마다 나눠 쓰기, 같은 종류의 것은 모두 같은 모양으로 만들기, 정수 배열로 이은 격자 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Grid } from './combat';
import {
  DT,
  ENEMIES,
  FINALE_TIME,
  SnapshotEncoder,
  addPlayer,
  buildSnapshot,
  closeChest,
  createWorld,
  maxHpOf,
  pickOffer,
  setInput,
  sfc32,
  snapshotRows,
  spawnEnemy,
  step,
  type Player,
  type World,
} from './index';

/** 넷이 저마다 다른 강화를 가지고 흩어져 싸우는 판. 결전 직전에서 시작한다 */
function busy(seed: number): { w: World; ps: Player[] } {
  const w = createWorld(seed);
  const ps = Array.from({ length: 4 }, (_, i) => addPlayer(w, `p${i}`));
  const ups = [{ firewall: 8, hotfix: 8 }, { rubber_duck: 8, canary: 8, night_owl: 8 }, { monitoring: 1, fork_bomb: 1 }, { grass: 1, friday_deploy: 1 }];
  ps.forEach((p, i) => {
    p.up = { ...ups[i], stack_overflow: 5 };
    p.level = 50;
    p.adrNo = 4;
    p.x = i * 150;
  });
  w.tick = Math.round(FINALE_TIME / DT) - 100;
  w.time = w.tick * DT;
  w.wave = 27;
  return { w, ps };
}

function run(w: World, ps: Player[], ticks: number, each: (i: number) => void): void {
  for (let i = 0; i < ticks; i++) {
    ps.forEach((p, k) => {
      if (p.offers) pickOffer(w, p.id, 0);
      closeChest(w, p.id);
      p.hp = maxHpOf(p);
      setInput(w, p.id, Math.cos(i / 40 + k), Math.sin(i / 40 + k));
    });
    if (i === 300) Object.assign(ps[3]!, { hp: 0, alive: false }); // 쓰러진 사람도 하나
    step(w, DT);
    w.events.length = 0;
    each(i);
  }
}

test('나눠 쓴 줄로 만든 스냅샷은 저마다 새로 만든 것과 같다. 부호화는 나눠 쓴 줄을 고치지 않는다', () => {
  const { w, ps } = busy(7);
  const encs = ps.map(() => new SnapshotEncoder());
  let pets = 0;
  run(w, ps, 500, () => {
    const rows = snapshotRows(w);
    pets += rows.pets.length;
    ps.forEach((p, k) => {
      const fresh = buildSnapshot(w, p.id)!;
      const shared = buildSnapshot(w, p.id, undefined, undefined, rows)!;
      encs[k]!.encode(shared);
      assert.deepEqual(shared, fresh);
    });
  });
  assert.ok(pets > 0 && w.finale.at !== null);
});

test('적·투사체·영역·경험치는 처음부터 모든 칸을 가지고 태어난다: 종류나 겪은 일에 따라 모양이 갈리면 틱이 느려진다', () => {
  const { w, ps } = busy(8);
  for (const type of ['boss_bug', 'stack_trace', 'todo_swarm', 'y2k'] as const) spawnEnemy(w, type, ps[0]!);
  const shapes = { enemies: new Set<string>(), shots: new Set<string>(), zones: new Set<string>(), gems: new Set<string>() };
  run(w, ps, 500, () => {
    for (const k of ['enemies', 'shots', 'zones', 'gems'] as const) for (const o of w[k]) shapes[k].add(Object.keys(o).join());
  });
  for (const [k, seen] of Object.entries(shapes)) assert.equal(seen.size, 1, `${k}: ${[...seen].join(' / ')}`);
});

test('격자: 어디서 찾아도 하나하나 견준 것과 같다. 표의 같은 자리를 나눠 쓰는 먼 칸의 적은 섞이지 않고, 한 칸 안에서는 놓은 차례대로 나온다', () => {
  const r = sfc32(99);
  const w = createWorld(9);
  const p = addPlayer(w, 'a');
  // 한곳에 몰린 적과, 표가 한 바퀴 도는 거리(1,536px)만큼 떨어진 적, 음수 자리
  for (let i = 0; i < 400; i++) {
    const far = Math.floor(r() * 3 - 1) * 1536;
    spawnEnemy(w, (['bug', 'oom', 'monolith', 'outage'] as const)[i === 5 ? 3 : i % 3]!, p, far + (r() - 0.5) * 500, -far + (r() - 0.5) * 500);
  }
  w.enemies[7]!.hp = 0;
  const grid = new Grid(w.enemies);
  for (let i = 0; i < 300; i++) {
    const [x, y, d] = [(r() - 0.5) * 3600, (r() - 0.5) * 3600, r() * 320];
    const got = grid.within(x, y, d);
    assert.equal(new Set(got).size, got.length, '두 번 나오지 않는다');
    const want = w.enemies.filter((e) => e.hp > 0 && (e.x - x) ** 2 + (e.y - y) ** 2 <= (d + ENEMIES[e.type].r) ** 2);
    assert.deepEqual(got.map((e) => e.id).sort((a, b) => a - b), want.map((e) => e.id));
    const last = new Map<string, number>();
    for (const e of got) {
      const cell = `${Math.floor(e.x / 48)},${Math.floor(e.y / 48)}`;
      assert.ok(e.id > (last.get(cell) ?? 0));
      last.set(cell, e.id);
    }
  }
});
