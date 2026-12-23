/** 서버 CPU 를 위한 두 가지 (1.2.0): 스냅샷의 줄을 사람마다 나눠 쓰기, 같은 종류의 것은 모두 같은 모양으로 만들기 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DT,
  FINALE_TIME,
  SnapshotEncoder,
  addPlayer,
  buildSnapshot,
  closeChest,
  createWorld,
  maxHpOf,
  pickOffer,
  setInput,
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
