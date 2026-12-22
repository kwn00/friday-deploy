import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT, PASSIVE_IDS, UPGRADES, addPlayer, buildSnapshot, createWorld, decodeSnapshot, encodeSnapshot, step, type Snapshot, type UpgradeId } from '@friday-deploy/shared';
import { MOST_2FA_SHIELDS, MOST_DUCKS, WIDEST_FIREWALL, evolvedLook } from './evolved-look';

/** 이 강화로 둘이 하는 판을 조금 돌리고, 동료가 받은 스냅샷에서 이 사람의 줄을 꺼낸다 (이진 형식을 거친다) */
function rowSeenByMate(up: Partial<Record<UpgradeId, number>>): Snapshot['p'][number] {
  const w = createWorld(7);
  const a = addPlayer(w, 'a');
  const b = addPlayer(w, 'b');
  a.up = up;
  b.up = {};
  for (const p of [a, b]) p.shield = 1e9;
  for (let i = 0; i < 4; i++) step(w, DT);
  return decodeSnapshot(encodeSnapshot(buildSnapshot(w, b.id)!)).p.find((p) => p[0] === a.id)!;
}
const allPassives = Object.fromEntries(PASSIVE_IDS.map((id) => [id, UPGRADES[id].max]));

test('진화 모습: 동료의 재료 무기는 패시브를 모두 모아도 진화로 보이지 않고, 진화한 무기는 패시브가 없어도 진화로 보인다', () => {
  assert.deepEqual([MOST_DUCKS, WIDEST_FIREWALL, MOST_2FA_SHIELDS], [6, 90, 3]);
  const plain = { ducks: false, aura: false, shield: false };
  const materials = rowSeenByMate({ rubber_duck: 8, firewall: 8, two_factor: 7, ...allPassives });
  assert.deepEqual([materials[6], materials[10], materials[11]], [6, 90, 3], '재료로 나올 수 있는 가장 큰 값');
  assert.deepEqual(evolvedLook(materials, null), plain);
  assert.deepEqual(evolvedLook(rowSeenByMate({}), null), plain);
  const evolved = rowSeenByMate({ code_review: 1, do_not_disturb: 1, security_key: 1 });
  assert.deepEqual(evolvedLook(evolved, null), { ducks: true, aura: true, shield: true }, JSON.stringify(evolved));
});

test('진화 모습: 나는 스냅샷의 값이 아니라 내 강화 단계로 안다 (방패가 줄어도 보안 키로 보인다)', () => {
  const row = rowSeenByMate({ security_key: 1 });
  row[11] = 1;
  assert.equal(evolvedLook(row, { security_key: 1 }).shield, true);
  assert.equal(evolvedLook(row, { two_factor: 7 }).shield, false);
  assert.deepEqual(evolvedLook(row, { code_review: 1, do_not_disturb: 1 }), { ducks: true, aura: true, shield: false });
});
