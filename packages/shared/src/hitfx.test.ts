/**
 * 0.7.0 타격감: 화면의 피해 숫자와 진화한 무기의 표시가 스냅샷에 실리는지.
 * 판정은 그대로 서버가 한다: 여기 실리는 것은 그림을 위한 값뿐이다.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT, ZONE_KINDS, addPlayer, buildSnapshot, createWorld, decodeSnapshot, encodeSnapshot, step, type Enemy, type World } from './index';

const enemy = (id: number, x: number, y: number, hp: number): Enemy => ({ id, type: 'merge_conflict', x, y, hp, spd: 0, frozen: 0, kbTaken: 0, resFreeze: 0, kbTime: 0, kbMult: 0, vx: 0, vy: 0, life: 0, hit: false });

function quiet(seed: number): { w: World; pid: number } {
  const w = createWorld(seed);
  const p = addPlayer(w, 'a');
  p.xpNext = 1e9;
  p.cd.console_log = 1e9;
  w.itemCd = 1e9;
  w.magnetCd = 1e9;
  w.spawnCd = 1e9;
  return { w, pid: p.id };
}

test('피해 숫자: 쓰러진 적은 마지막 피해와 함께 한 번만 알린다 (건너뛴 스냅샷이 있어도 다음 것에 실린다)', () => {
  const { w, pid } = quiet(701);
  const p = w.players.get(pid)!;
  const bug = enemy(8801, p.x + 40, p.y, 5);
  w.enemies.push(bug);
  step(w, DT);
  let sent = w.tick;
  w.shots.push({ id: 8802, kind: 'log', owner: p.id, x: bug.x, y: bug.y, vx: 0, vy: 0, ttl: 1, dmg: 30, pierce: 0, r: 4, hit: new Set(), life: 1, age: 0, rehit: 0, turn: 0, w: 'console_log' });
  step(w, DT);
  // 이 틱의 스냅샷을 보내지 못하고(버퍼가 차서) 한 틱이 더 지났다
  step(w, DT);
  const snap = buildSnapshot(w, pid, sent)!;
  assert.deepEqual(snap.k, [[8801, 30, 0]], '쓰러진 적, 마지막 피해(넘친 만큼 그대로), 치명타 아님');
  assert.ok(!snap.e.some((e) => e[0] === 8801), '쓰러진 적은 목록에 없다');
  const back = decodeSnapshot(encodeSnapshot(snap));
  assert.deepEqual(back.k, snap.k, '이진 변환을 거쳐도 그대로');
  sent = w.tick;
  step(w, DT);
  assert.deepEqual(buildSnapshot(w, pid, sent)!.k, [], '한 번만');
});

test('피해 숫자: 치명타는 표시가 붙고, 아주 큰 피해도 한 수로 오간다', () => {
  const { w, pid } = quiet(702);
  const p = w.players.get(pid)!;
  const tank = enemy(8811, p.x + 40, p.y, 1e9);
  w.enemies.push(tank);
  step(w, DT);
  tank.hit = true;
  tank.dmgTick = 123456.7;
  tank.critTick = true;
  const snap = buildSnapshot(w, pid)!;
  const row = snap.e.find((e) => e[0] === 8811)!;
  assert.deepEqual(row.slice(4), [1, 0, 99999, 1], '맞음, 얼지 않음, 잘린 피해, 치명타');
  assert.deepEqual(decodeSnapshot(encodeSnapshot(snap)).e.find((e) => e[0] === 8811)!.slice(4), [1, 0, 99999, 1]);
});

test('진화한 무기 표시: 재료 무기와 같은 그림을 쓰는 영역도 진화한 것이면 표시가 붙는다 (핫 리로드와 HMR 의 번개)', () => {
  for (const [w8, evo] of [['hot_reload', 0], ['hmr', 1]] as const) {
    const { w, pid } = quiet(703);
    const p = w.players.get(pid)!;
    p.up = { [w8]: w8 === 'hmr' ? 1 : 8 };
    for (let i = 0; i < 6; i++) w.enemies.push(enemy(8820 + i, p.x + 30 + i * 10, p.y + 10, 1e9));
    let bolt: number[] | undefined;
    for (let i = 0; i < 80 && !bolt; i++) {
      step(w, DT);
      bolt = decodeSnapshot(encodeSnapshot(buildSnapshot(w, pid)!)).z.find((z) => ZONE_KINDS[z[1]!] === 'bolt');
    }
    assert.ok(bolt, `${w8}: 번개가 떨어진다`);
    assert.equal(bolt![7], evo, w8);
  }
});
