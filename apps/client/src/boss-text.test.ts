import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENEMIES, ENEMY_IDS, STAGE_IDS, type EnemyId, type Snapshot } from '@friday-deploy/shared';
import { BOSS_LEAD, BOSS_TAG, HpTrail, TRAIL_MS, barBoss, bigBossesAt, bossAhead, bossFell, isBigBoss, phaseOf, tookText } from './boss-text';

test('보스: 월요일 아침 빼고 보스마다 이름표 문구가 있다 (장애 등급으로 시작하고, 좁은 화면에 두 줄을 넘지 않는다)', () => {
  for (const id of ENEMY_IDS.filter((e) => ENEMIES[e].boss && e !== 'monday')) {
    const tag = BOSS_TAG[id];
    assert.ok(tag, `${id}: 문구가 없다`);
    assert.match(tag, /^SEV[0-3] · .+/);
    assert.ok(tag.length <= 30, tag);
  }
  assert.equal(isBigBoss('boss_bug'), false);
  assert.equal(isBigBoss('monday'), false);
  assert.equal(isBigBoss('outage'), true);
  assert.equal(isBigBoss('bug'), false);
});

test('보스 예고: 큰 보스가 오는 분의 3초 전에 한 번. 왕버그만 오는 분에는 없다', () => {
  for (const stage of STAGE_IDS) {
    let warned: number[] = [];
    for (let t = 0; t < 1800; t += 0.05) if (bossAhead(stage, t, t + 0.05)) warned.push(Math.round((t + 0.05 + BOSS_LEAD) / 60));
    const want = Array.from({ length: 30 }, (_, m) => m).filter((m) => m > 0 && bigBossesAt(stage, m).length > 0);
    assert.deepEqual(warned, want, stage);
    assert.ok(warned.includes(6) && warned.includes(28) && !warned.includes(29));
    warned = [];
  }
  assert.deepEqual(bigBossesAt('office', 28), ['outage'], '28분에는 웨이브의 보스 대신 전면 장애');
  assert.equal(bossAhead('office', 100, 400), false, '오래 건너뛴 것은 알리지 않는다');
  assert.equal(bossAhead('office', 357, 357), false, '멈춰 있는 동안');
});

test('전면 장애의 단계: 서버가 멈추는 경계(2/3, 1/3)를 올림한 값이 새 단계의 첫 값이다', () => {
  assert.deepEqual([100, 68, Math.ceil((2 / 3) * 100), 35, Math.ceil(100 / 3), 1].map(phaseOf), [0, 0, 1, 1, 2, 2]);
});

const view = (x: number, y = 0): Snapshot => ({ view: [x, y] }) as unknown as Snapshot;
const boss = (type: EnemyId, x: number): Snapshot['e'][number] => [1, ENEMY_IDS.indexOf(type), x, 0, 0, 0, 0, 0];

test('해결: 가까이에서 사라지면 쓰러진 것, 시야 끝(420px)에서 사라지면 멀어진 것. 전면 장애만은 어디서든 쓰러진 것', () => {
  assert.ok(bossFell(boss('monolith', 200), view(0), view(2)));
  assert.ok(!bossFell(boss('monolith', 410), view(0), view(-5)));
  assert.ok(!bossFell(boss('monolith', 100), view(0), view(900)), '관전하던 사람이 바뀌어 시점이 멀리 옮겨 갔다');
  assert.ok(bossFell(boss('outage', 2000), view(0), view(0)));
});

test('걸린 시간과 뒤따르는 흰 띠 (0.4초 전의 체력)', () => {
  assert.deepEqual([0.2, 43.4, 59.6, 67, 125].map(tookText), ['1초', '43초', '1분 00초', '1분 07초', '2분 05초']);
  const t = new HpTrail();
  for (let ms = 0; ms <= 1000; ms += 50) t.push(ms, 100 - ms / 20);
  assert.equal(t.at(1000), 100 - (1000 - TRAIL_MS) / 20);
  assert.equal(t.at(1000 + TRAIL_MS), 50);
  t.reset();
  assert.equal(t.at(0), 0);
});

test('boss-text: 막대는 전면 장애가 있으면 언제나 그것, 없으면 가장 많이 깎인 큰 보스', () => {
  const mainframe = { id: 1, type: 'mainframe', pct: 12 } as const;
  const outage = { id: 2, type: 'outage', pct: 100 } as const;
  const y2k = { id: 3, type: 'y2k', pct: 40 } as const;
  assert.equal(barBoss([mainframe, outage, y2k], 1), outage, '더 깎인 보스가 남아 있어도 결전의 막대');
  assert.equal(barBoss([y2k, mainframe], -1), mainframe);
  assert.equal(barBoss([{ ...y2k, pct: 12 }, mainframe], 1), mainframe, '같으면 보이던 것 그대로');
  assert.equal(barBoss([{ id: 4, type: 'boss_bug', pct: 5 }], -1), null, '왕버그는 막대가 없다');
  assert.equal(barBoss([], 1), null);
});
