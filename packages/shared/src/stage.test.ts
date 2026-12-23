/**
 * 두 번째 스테이지와 스테이지 고르기 (0.8.0)
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ADR_TIMES,
  BOARD_IDS,
  DEFAULT_STAGE,
  DT,
  ENEMIES,
  ENEMY_IDS,
  PLAYER_BASE_SPEED,
  STAGE,
  STAGES,
  STAGE_IDS,
  addPlayer,
  boardFor,
  boardKind,
  boardStage,
  createWorld,
  isBoardId,
  isStageId,
  parseClientMsg,
  setInput,
  stageAt,
  step,
  type ChestOdds,
  type EnemyId,
  type StageId,
  type World,
} from './index';

const tok = 'a'.repeat(24);
const hello = (extra: string) => `{"t":"hello","v":18,"token":"${tok}","name":"a","mode":"solo"${extra}}`;

test('스테이지 목록: 첫 스테이지는 사무실이고, 스테이지마다 이름·아이콘·설명·30분 웨이브가 있다', () => {
  assert.equal(DEFAULT_STAGE, 'office');
  assert.equal(STAGE_IDS[0], DEFAULT_STAGE, '통신 번호 0 은 첫 스테이지');
  assert.equal(STAGES.office.waves, STAGE, '사무실은 예전 웨이브 그대로');
  for (const id of STAGE_IDS) {
    const s = STAGES[id];
    assert.ok(s.name && s.icon && s.blurb, id);
    assert.ok(s.blurb.length <= 20, `${id} 설명은 짧게 (${s.blurb})`);
    assert.equal(s.waves.length, 30, `${id}: 0분~29분`);
    assert.ok(s.hpMul >= 1 && s.hpMul <= 2, `${id} hpMul ${s.hpMul}`);
    assert.ok(ENEMY_IDS.includes(s.swarm), `${id} swarm`);
    for (const [m, w] of s.waves.entries()) {
      assert.ok(w.types.length > 0 && w.min > 0 && w.interval > 0, `${id} ${m}분`);
      for (const t of w.types) assert.ok(ENEMY_IDS.includes(t) && !ENEMIES[t].boss, `${id} ${m}분 ${t}`);
      if (w.boss) assert.ok(ENEMY_IDS.includes(w.boss.type), `${id} ${m}분 보스`);
    }
  }
  assert.equal(stageAt(0), 'office');
  assert.equal(stageAt(1), 'basement');
  assert.equal(stageAt(STAGE_IDS.length), undefined);
  assert.equal(isStageId('basement'), true);
  assert.equal(isStageId('toString'), false);
  assert.equal(isStageId(1), false);
});

test('지하실: 새 적들만 나오고(첫 스테이지 적과 겹치지 않는 것이 대부분), 보스 둘이 있다', () => {
  const office = new Set(STAGE.flatMap((w) => w.types));
  const basement = new Set(STAGES.basement.waves.flatMap((w) => w.types));
  const fresh = [...basement].filter((t) => !office.has(t));
  assert.ok(fresh.length >= 6, `새 일반 적 ${fresh.length}종`);
  const bosses = new Set(STAGES.basement.waves.flatMap((w) => (w.boss ? [w.boss.type] : [])));
  assert.ok(bosses.has('mainframe') && bosses.has('y2k'), [...bosses].join(','));
  assert.ok(ENEMY_IDS.length < 64, '적 번호는 6비트');
});

/** 1초에 쏟아지는 체력: 최소를 채운 뒤에는 간격마다 종류마다 한 마리씩 나온다 */
const hpPerSecond = (id: StageId, m: number): number => {
  const { waves, hpMul } = STAGES[id];
  const w = waves[m]!;
  return (w.types.reduce((sum, t) => sum + ENEMIES[t].hp, 0) * hpMul) / w.interval;
};

test('처음 몇 분에 급격한 벽이 없다: 떼어 놓을 수 없는 빠른 적은 4분부터 조금씩, 쏟아지는 체력도 아직 잡을 만큼만', () => {
  // 1.0.0 의 지하실: 2분에 플레이어와 같은 속도의 적이 22.5마리(최소 45의 반), 3분에 초당 체력 216. 그 1분에 쓰러진 봇이 25~98% 였다 (봇 다섯 종류)
  for (const id of STAGE_IDS) {
    for (const [m, w] of STAGES[id].waves.entries()) {
      if (m >= 9) break;
      const fast = (w.min * w.types.filter((t) => ENEMIES[t].speed >= PLAYER_BASE_SPEED).length) / w.types.length;
      if (m < 4) assert.equal(fast, 0, `${id} ${m}분: 플레이어만큼 빠른 적이 벌써 나온다`);
      else assert.ok(fast <= 18, `${id} ${m}분: 플레이어만큼 빠른 적이 ${fast}마리`);
      if (m < 5) assert.ok(hpPerSecond(id, m) <= 150, `${id} ${m}분: 1초에 체력 ${hpPerSecond(id, m).toFixed(0)}`);
    }
  }
});

test('지하실은 어느 분에도 사무실보다 적이 적거나 무르지 않다', () => {
  for (const [m, w] of STAGES.basement.waves.entries()) {
    assert.ok(w.min >= STAGE[m]!.min, `${m}분: 최소 ${w.min} < 사무실 ${STAGE[m]!.min}`);
    // 깨지는 테스트(lvHp)는 두 스테이지에 같이 나오므로 레벨 1 의 체력으로 견줘도 된다
    assert.ok(hpPerSecond('basement', m) >= hpPerSecond('office', m), `${m}분: 1초에 체력 ${hpPerSecond('basement', m).toFixed(0)} < 사무실 ${hpPerSecond('office', m).toFixed(0)}`);
  }
});

/** m 분이 시작되는 틱까지 돌린 월드 (1레벨, 무기 없음) */
function atMinute(stage: StageId, m: number, seed = 21): World {
  const w = createWorld(seed);
  w.stage = stage;
  const p = addPlayer(w, 'a');
  p.up = {};
  p.xpNext = 1e9;
  p.hp = 1e9;
  p.adrNo = ADR_TIMES.length; // 결정이 끼어들지 않게
  w.itemCd = w.magnetCd = 1e9;
  w.tick = Math.round((m * 60) / DT) - 1;
  w.time = w.tick * DT;
  w.wave = m - 1;
  step(w, DT);
  return w;
}

test('졸개는 7분부터 1분마다 질겨진다 (사무실 34%, 지하실 18%). 보스는 그대로다', () => {
  assert.deepEqual(STAGE_IDS.map((id) => STAGES[id].growth), [0.34, 0.18]);
  for (const id of STAGE_IDS) {
    for (const m of [1, 7, 8, 13, 27]) {
      const mult = 1 + STAGES[id].growth * Math.max(0, m - 7);
      const mobs = atMinute(id, m).enemies.filter((e) => !ENEMIES[e.type].boss);
      assert.ok(mobs.length > 0);
      for (const e of mobs) assert.ok(Math.abs(e.hp - ENEMIES[e.type].hp * STAGES[id].hpMul * mult) < 1e-6 && e.hp === e.maxHp, `${id} ${m}분 ${e.type} ${e.hp}`);
    }
  }
});

test('후반 보스: 16분부터 체력 2.2배(모놀리스·메인프레임은 1.7배). 16~26분에는 짝수 분마다 보스가 더 온다 (보통의 0.96배, 가장 작은 상자)', () => {
  const extra = { 16: 'legacy_code', 18: 'spaghetti', 20: 'monolith', 22: 'god_class', 24: 'y2k', 26: 'mainframe' } as Partial<Record<number, EnemyId>>;
  for (const id of STAGE_IDS) {
    for (let m = 1; m < 28; m++) {
      const table = STAGES[id].waves[m]!.boss;
      const want: [EnemyId, number, ChestOdds][] = [];
      const hp = (t: EnemyId, mult: number): number => ENEMIES[t].hp * STAGES[id].hpMul * mult;
      if (table) want.push([table.type, hp(table.type, m < 16 ? 1 : table.type === 'monolith' || table.type === 'mainframe' ? 1.7 : 2.2), table.chest]);
      const more = extra[m];
      if (more) want.push([more, hp(more, 0.96), [1, 0, 0, 0]]);
      const got = atMinute(id, m).enemies.filter((e) => ENEMIES[e.type].boss);
      assert.deepEqual(got.map((e) => [e.type, e.chest]), want.map(([t, , c]) => [t, c]), `${id} ${m}분`);
      got.forEach((e, i) => assert.ok(Math.abs(e.hp - want[i]![1]) < 1e-6 && e.maxHp === e.hp, `${id} ${m}분 ${e.type} ${e.hp}`));
    }
  }
});

test('보스에 닿아서 다치는 양은 예고하고 때리는 공격보다 작다. 새 버그 셋은 웨이브 표에 섞이지 않는다', () => {
  for (const t of ENEMY_IDS) if (ENEMIES[t].boss && !ENEMIES[t].killRes) assert.ok(ENEMIES[t].power <= 12, `${t} ${ENEMIES[t].power}`);
  for (const id of STAGE_IDS) for (const w of STAGES[id].waves) for (const t of [...w.types, w.boss?.type]) assert.ok(t !== 'stack_trace' && t !== 'oom' && t !== 'outage');
});

test('hello.stage 와 stage 메시지: 목록 안의 정수만 받는다', () => {
  assert.equal(parseClientMsg(hello(''))?.t, 'hello');
  assert.equal((parseClientMsg(hello('')) as { stage?: number }).stage, undefined, '없으면 없는 대로 (서버가 첫 스테이지로)');
  assert.equal((parseClientMsg(hello(',"stage":1')) as { stage?: number }).stage, 1);
  for (const bad of ['-1', '2', '1.5', '"basement"', 'null', 'true', '1e9']) assert.equal(parseClientMsg(hello(`,"stage":${bad}`)), null, bad);
  assert.deepEqual(parseClientMsg('{"t":"stage","choice":1}'), { t: 'stage', choice: 1 });
  assert.deepEqual(parseClientMsg('{"t":"stage","choice":0,"host":true}'), { t: 'stage', choice: 0 });
  for (const bad of ['{"t":"stage"}', '{"t":"stage","choice":2}', '{"t":"stage","choice":-1}', '{"t":"stage","choice":"basement"}', '{"t":"stage","choice":0.5}'])
    assert.equal(parseClientMsg(bad), null, bad);
});

test('순위표 이름: 첫 스테이지는 예전 이름(solo, coop) 그대로, 다른 스테이지는 뒤에 스테이지가 붙는다', () => {
  assert.equal(boardFor('solo', 'office'), 'solo');
  assert.equal(boardFor('coop', 'office'), 'coop');
  assert.equal(boardFor('solo', 'basement'), 'solo-basement');
  assert.equal(boardFor('coop', 'basement'), 'coop-basement');
  assert.deepEqual(BOARD_IDS, ['solo', 'coop', 'solo-basement', 'coop-basement']);
  for (const b of BOARD_IDS) {
    assert.ok(isBoardId(b), b);
    assert.equal(boardFor(boardKind(b), boardStage(b)), b, b);
  }
  for (const bad of ['solo-', 'solo-office', 'coop-nope', 'hacked', 'SOLO', '', 1, null]) assert.equal(isBoardId(bad), false, String(bad));
});

test('sim: 지하실에서는 지하실 웨이브의 적이 나오고, 체력이 사무실보다 높다', () => {
  const spawned = (stage: 'office' | 'basement') => {
    const w = createWorld(11);
    w.stage = stage;
    const p = addPlayer(w, 'a');
    p.xpNext = 1e9;
    p.cd.console_log = 1e9;
    w.itemCd = 1e9;
    w.magnetCd = 1e9;
    setInput(w, p.id, 0, 0);
    w.tick = Math.round(60 / DT); // 1분
    w.time = w.tick * DT;
    for (let i = 0; i < 40; i++) step(w, DT);
    return w.enemies;
  };
  const office = spawned('office');
  const basement = spawned('basement');
  assert.ok(basement.length > 0);
  const allowed = new Set([...STAGES.basement.waves[1]!.types, STAGES.basement.waves[1]!.boss?.type, STAGES.basement.swarm]);
  for (const e of basement) assert.ok(allowed.has(e.type), e.type);
  const officeTypes = new Set(STAGE[1]!.types);
  assert.ok(basement.some((e) => !officeTypes.has(e.type)), '사무실 적과 다른 종류');
  // 같은 종류라면 체력이 hpMul 배
  const hpOf = (list: typeof office, t: string) => list.find((e) => e.type === t && !ENEMIES[e.type].boss)?.hp;
  for (const t of STAGES.basement.waves[1]!.types) {
    const h = hpOf(basement, t);
    if (h !== undefined) assert.ok(Math.abs(h - ENEMIES[t].hp * STAGES.basement.hpMul) < 1e-6 || h > ENEMIES[t].hp, `${t} ${h}`);
  }
});
