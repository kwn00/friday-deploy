import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ADR_TIMES,
  CHARACTER_IDS,
  DND_HEAL_PER_BURN,
  DND_HEAL_PER_SECOND,
  DT,
  ENEMIES,
  ENEMY_VIEW_RADIUS,
  EVOLUTIONS,
  GRASS_CELL,
  GRASS_GROWTH,
  GRASS_STAGES,
  GRASS_STAGE_SECONDS,
  HACKATHON_BONUS_MAX,
  HACKATHON_BONUS_RATE,
  EARLY_TIME,
  INVULN_SECONDS,
  MAX_GEMS,
  PASSIVE_IDS,
  SHOT_KINDS,
  UPGRADES,
  UPGRADE_IDS,
  WEAPON_IDS,
  WEAPON_SLOTS,
  ZONE_KINDS,
  addPlayer,
  buildSnapshot,
  createWorld,
  decodeSnapshot,
  encodeSnapshot,
  evolutionOf,
  evolutionsUsing,
  evolvedAway,
  isWeapon,
  maxHpOf,
  ownedUpgrades,
  pickOffer,
  readyEvolutions,
  removePlayer,
  setInput,
  step,
  xpForLevel,
  upgradesOf,
  effectiveStats,
  weaponStats,
  type ChestOdds,
  type Enemy,
  type Player,
  type UpgradeId,
  type World,
} from './index';
import { BREAKPOINT_FREEZE, WATCH_ORBIT, auraRadius, duckState, hit } from './combat';

const enemy = (id: number, x: number, y: number, type: Enemy['type'] = 'merge_conflict', hp = 1e9): Enemy => ({ id, type, x, y, hp, spd: 1, frozen: 0, kbTaken: 0, resFreeze: 0, kbTime: 0, kbMult: 0, vx: 0, vy: 0, life: 0, hit: false });

/** 아무것도 저절로 생기지 않는 월드 (스폰·아이템·레벨업이 끼어들지 않게) */
function quietWorld(seed: number): { w: World; p: Player } {
  const w = createWorld(seed);
  const p = addPlayer(w, 'a');
  p.xpNext = 1e9;
  w.itemCd = 1e9;
  w.magnetCd = 1e9;
  noSpawn(w);
  return { w, p };
}
function noSpawn(w: World): void {
  w.wave = Math.floor((w.time + DT) / 60);
  w.spawnCd = 1e9;
}
/** 스폰된 적은 치우고 놓아 둔 적만 남긴 채 한 틱 */
function tick(w: World, keep: Enemy[]): void {
  w.enemies = w.enemies.filter((e) => keep.includes(e));
  for (const e of keep) if (!w.enemies.includes(e) && e.hp > 0) w.enemies.push(e);
  noSpawn(w);
  step(w, DT);
  w.enemies = w.enemies.filter((e) => keep.includes(e));
}
/** 발밑에 보물상자를 두고 연다 (odds: [기본 단계, 5개 %, 3개 %, 1개 %]) */
function openChestHere(w: World, p: Player, odds: ChestOdds = [1, 0, 0, 0]): UpgradeId[] {
  w.items.push({ id: w.nextId++, kind: 'chest', x: p.x, y: p.y, ttl: Infinity, chest: odds });
  const before = w.events.length;
  tick(w, []);
  const ev = w.events.slice(before).find((e) => e.type === 'chest');
  assert.ok(ev && ev.type === 'chest', '상자가 열렸다');
  return ev.items;
}
const maxOf = (id: UpgradeId): number => UPGRADES[id].max;

test('진화 목록: 재료는 진화하지 않은 무기(최대 단계가 있는 것), 짝은 패시브, 재료가 겹치지 않는다', () => {
  assert.equal(EVOLUTIONS.length, 21);
  const used = new Set<UpgradeId>();
  for (const e of EVOLUTIONS) {
    assert.ok(isWeapon(e.id) && evolutionOf(e.id) === e, e.id);
    assert.ok(WEAPON_IDS.indexOf(e.id) >= 23, `${e.id}: 원래 무기 뒤에 붙였다 (통신 순서)`);
    assert.ok(e.from.length === 1 || e.from.length === 2, e.id);
    // 짝 패시브가 없는 것은 합치기 (무기 둘)
    assert.equal(e.with === null, e.from.length === 2, `${e.id}: 합치기는 무기 둘, 짝 패시브 없음`);
    for (const f of e.from) {
      assert.ok(isWeapon(f) && !evolutionOf(f) && maxOf(f) > 1, `${e.id}: 재료 ${f}`);
      assert.ok(!used.has(f), `${f} 는 진화 하나에만 쓰인다`);
      used.add(f);
    }
    if (e.with) assert.ok((PASSIVE_IDS as readonly string[]).includes(e.with), `${e.id}: 짝 ${e.with} 는 패시브`);
  }
  assert.deepEqual(evolutionsUsing('ping_pong').map((e) => e.id), ['websocket']);
  assert.deepEqual(evolutionsUsing('night_owl').map((e) => e.id), ['monitoring']);
  // 0.4.0 에 더한 진화
  assert.deepEqual(evolutionsUsing('rollback').map((e) => e.id), ['git_reset']);
  assert.deepEqual(evolutionsUsing('deploy_prayer').map((e) => e.id), ['git_reset']);
  assert.deepEqual(evolutionsUsing('regex').map((e) => e.id), ['grep_r']);
  assert.deepEqual(evolutionsUsing('cdn').map((e) => e.id), ['grep_r']);
  assert.deepEqual(evolutionsUsing('ai_agent').map((e) => e.id), ['agi']);
  // 0.6.0 에 더한 진화
  const pairs060: [string, string, string][] = [
    ['copy_paste', 'ctrl_x', 'stack_overflow'],
    ['taocp', 'brick_book', 'dark_mode'],
    ['hmr', 'hot_reload', 'mech_keyboard'],
    ['wfh', 'keyboard_cat', 'work_life'],
    ['doomscroll', 'infinite_scroll', 'dual_monitor'],
    ['absolute_zero', 'code_freeze', 'coffee'],
    ['fork_bomb', 'logic_bomb', 'git_fork'],
  ];
  for (const [id, from, pair] of pairs060) {
    assert.deepEqual(evolutionsUsing(from as UpgradeId).map((e) => e.id), [id], from);
    assert.equal(evolutionsUsing(pair as UpgradeId)[0]?.id, id, pair);
  }
  // 1.1.0 에 더한 진화: 남은 패시브가 스냅샷뿐이라, 이미 다른 진화의 짝인 패시브 다섯이 진화 둘의 짝이 됐다 (앞의 것이 먼저)
  const shared110: [string, string, string, string][] = [
    ['code_review', 'rubber_duck', 'keep_alive', 'websocket'],
    ['do_not_disturb', 'firewall', 'work_life', 'wfh'],
    ['grass', 'commit_history', 'side_project', 'agi'],
    ['security_key', 'two_factor', 'mech_keyboard', 'hmr'],
    ['hackathon', 'sprint', 'coffee', 'absolute_zero'],
  ];
  for (const [id, from, pair, other] of shared110) {
    assert.deepEqual(evolutionsUsing(from as UpgradeId).map((e) => e.id), [id], from);
    assert.deepEqual(evolutionsUsing(pair as UpgradeId).map((e) => e.id), [other, id], pair);
  }
  for (const id of PASSIVE_IDS) {
    const uses = evolutionsUsing(id).length;
    assert.equal(uses, id === 'snapshot' ? 0 : shared110.some(([, , pair]) => pair === id) ? 2 : 1, `${id}: 짝으로 쓰이는 진화 수`);
  }
  // 이제 모든 무기에 진화나 합치기가 있다
  for (const id of WEAPON_IDS) if (!evolutionOf(id)) assert.equal(evolutionsUsing(id).length, 1, `${id}: 진화 길`);
});

test('진화 조건: 재료 무기가 모두 최대 단계이고 짝 패시브가 있어야 하며, 한 번만 진화한다', () => {
  const ready = (up: Partial<Record<UpgradeId, number>>): string[] => readyEvolutions(up).map((e) => e.id);
  assert.deepEqual(ready({ console_log: 7, test_coverage: 1 }), [], '최대 단계 전');
  assert.deepEqual(ready({ console_log: 8 }), [], '짝 패시브가 없다');
  assert.deepEqual(ready({ console_log: 8, test_coverage: 1 }), ['debugger'], '짝 패시브는 1단계면 된다');
  assert.deepEqual(ready({ debugger: 1, console_log: 8, test_coverage: 5 }), [], '이미 진화했다');
  assert.deepEqual(ready({ canary: 8, night_owl: 7 }), [], '합치기는 둘 다 최대여야');
  assert.deepEqual(ready({ canary: 8, night_owl: 8 }), ['monitoring']);
  // 여럿이면 목록 순서대로
  assert.deepEqual(ready({ broadcast: 8, multicast: 8, ping_pong: 8, keep_alive: 1 }), ['websocket', 'flooding']);
  // 0.4.0 에 더한 진화: 재료 무기 최대 단계(8) + 짝 패시브 (단계는 상관없다)
  assert.deepEqual(ready({ rollback: 8, deploy_prayer: 1 }), ['git_reset']);
  assert.deepEqual(ready({ regex: 8, cdn: 3 }), ['grep_r']);
  assert.deepEqual(ready({ ai_agent: 8, side_project: 5 }), ['agi']);
  assert.deepEqual(ready({ rollback: 7, deploy_prayer: 5, regex: 7, cdn: 5, ai_agent: 7, side_project: 5 }), [], '최대 단계 전');
  assert.deepEqual(ready({ rollback: 8, regex: 8, ai_agent: 8, stack_overflow: 5, keep_alive: 5 }), [], '짝이 아닌 패시브');
  assert.deepEqual(ready({ git_reset: 1, rollback: 8, deploy_prayer: 1 }), [], '이미 진화했다');
  // 0.6.0 에 더한 진화: 멀티스레드는 6단계, 코드 프리즈는 7단계가 최대다
  assert.deepEqual(ready({ ctrl_x: 8, stack_overflow: 1 }), ['copy_paste']);
  assert.deepEqual(ready({ brick_book: 8, dark_mode: 1 }), ['taocp']);
  assert.deepEqual(ready({ hot_reload: 8, mech_keyboard: 1 }), ['hmr']);
  assert.deepEqual(ready({ keyboard_cat: 8, work_life: 1 }), ['wfh']);
  assert.deepEqual(ready({ infinite_scroll: 8, dual_monitor: 1 }), ['doomscroll']);
  assert.deepEqual(ready({ code_freeze: 7, coffee: 1 }), ['absolute_zero']);
  assert.deepEqual(ready({ logic_bomb: 6, git_fork: 1 }), ['fork_bomb']);
  assert.deepEqual(ready({ code_freeze: 6, coffee: 5, logic_bomb: 5, git_fork: 2 }), [], '최대 단계 전');
  // 1.1.0 에 더한 진화: 2단계 인증은 7단계가 최대다
  assert.deepEqual(ready({ rubber_duck: 8, keep_alive: 1 }), ['code_review']);
  assert.deepEqual(ready({ firewall: 8, work_life: 1 }), ['do_not_disturb']);
  assert.deepEqual(ready({ commit_history: 8, side_project: 1 }), ['grass']);
  assert.deepEqual(ready({ two_factor: 7, mech_keyboard: 1 }), ['security_key']);
  assert.deepEqual(ready({ sprint: 8, coffee: 1 }), ['hackathon']);
  assert.deepEqual(ready({ rubber_duck: 7, firewall: 7, commit_history: 7, two_factor: 6, sprint: 7, keep_alive: 5, work_life: 5, side_project: 5, mech_keyboard: 5, coffee: 5 }), [], '최대 단계 전');
  // 짝 하나로 두 진화를 모두 이룰 수 있다 (패시브는 없어지지 않는다). 하나를 이뤘어도 다른 하나는 그대로 가능하다
  assert.deepEqual(ready({ ping_pong: 8, rubber_duck: 8, keep_alive: 1 }), ['websocket', 'code_review']);
  assert.deepEqual(ready({ websocket: 1, rubber_duck: 8, keep_alive: 1 }), ['code_review']);
  assert.ok(evolvedAway({ grep_r: 1 }, 'regex') && evolvedAway({ agi: 1 }, 'ai_agent') && evolvedAway({ git_reset: 1 }, 'rollback'));
  assert.ok(!evolvedAway({ grep_r: 1 }, 'cdn'), '짝 패시브는 남는다');
  assert.ok(evolvedAway({ debugger: 1 }, 'console_log'));
  assert.ok(!evolvedAway({ debugger: 1 }, 'test_coverage'), '짝 패시브는 그대로 남는 것');
  assert.ok(!evolvedAway({ console_log: 8 }, 'console_log'));
});

test('보물상자: 진화할 수 있으면 그 몫이 진화가 되고, 재료 무기는 칸에서 빠진다. 짝 패시브는 남는다', () => {
  const { w, p } = quietWorld(301);
  p.up = { console_log: 8, test_coverage: 2, rubber_duck: 3 };
  const items = openChestHere(w, p);
  assert.deepEqual(items, ['debugger']);
  assert.equal(p.up.debugger, 1);
  assert.equal(p.up.console_log, undefined, '재료는 빠진다');
  assert.equal(p.up.test_coverage, 2, '짝 패시브는 그대로');
  assert.equal(p.up.rubber_duck, 3, '1개짜리 상자의 몫은 진화가 차지했다');
  assert.equal(p.tally.chest.debugger, 1, '통계: 진화한 횟수');
  assert.equal(p.tally.chest.console_log, undefined);
  // 다음 상자부터는 평소처럼 (진화한 무기는 더 오르지 않는다)
  // (무엇이 오를지는 비밀 난수다: 가진 것 중 최대가 아닌 러버덕이나 짝 패시브)
  const next = openChestHere(w, p);
  assert.equal(next.length, 1);
  assert.ok(next[0] === 'rubber_duck' || next[0] === 'test_coverage', `${next[0]}`);
  assert.equal(p.up.debugger, 1);
});

test('보물상자: 5개짜리 상자에서 진화와 강화가 함께, 진화할 것이 둘이면 둘 다', () => {
  const { w, p } = quietWorld(302);
  p.up = { canary: 8, night_owl: 8, hotfix: 8, prod_hotfix: 1, regex: 1 };
  const items = openChestHere(w, p, [3, 100, 0, 0]);
  assert.equal(items.length, 5);
  assert.deepEqual(items.slice(0, 2), ['friday_deploy', 'monitoring'], '진화가 먼저, 목록 순서대로');
  assert.ok(items.slice(2).every((id) => !evolutionOf(id)), '나머지는 평소처럼 오른다');
  for (const gone of ['canary', 'night_owl', 'hotfix'] as const) assert.equal(p.up[gone], undefined, gone);
  assert.deepEqual([p.up.friday_deploy, p.up.monitoring], [1, 1]);
  // 합치기로 무기 칸 하나가 빈다: 무기 4개(카나리아, 부엉이, 핫픽스, 정규표현식) → 3개(금요일 배포, 모니터링, 정규표현식)
  assert.equal(WEAPON_IDS.filter((id) => (p.up[id] ?? 0) > 0).length, 3);
});

test('보물상자: 0.4.0 의 진화 셋 (git reset --hard, grep -r, AGI) 도 재료가 빠지고 짝 패시브는 남으며, 목록 순서대로 바뀐다', () => {
  const { w, p } = quietWorld(317);
  p.up = { rollback: 8, deploy_prayer: 1, regex: 8, cdn: 2, ai_agent: 8, side_project: 3, console_log: 2 };
  const items = openChestHere(w, p, [3, 100, 0, 0]);
  assert.equal(items.length, 5);
  assert.deepEqual(items.slice(0, 3), ['git_reset', 'grep_r', 'agi'], '진화가 먼저, EVOLUTIONS 순서대로');
  assert.ok(items.slice(3).every((id) => !evolutionOf(id)), '나머지는 평소처럼 오른다');
  for (const gone of ['rollback', 'regex', 'ai_agent'] as const) assert.equal(p.up[gone], undefined, `재료 ${gone} 는 빠진다`);
  assert.deepEqual([p.up.git_reset, p.up.grep_r, p.up.agi], [1, 1, 1]);
  for (const kept of ['deploy_prayer', 'cdn', 'side_project'] as const) assert.ok((p.up[kept] ?? 0) >= 1, `짝 ${kept} 는 남는다`);
  // 진화는 칸을 그대로 쓴다: 무기 4개(롤백·정규표현식·AI 에이전트·console.log) → 4개
  assert.equal(WEAPON_IDS.filter((id) => (p.up[id] ?? 0) > 0).length, 4);
  assert.deepEqual([p.tally.chest.git_reset, p.tally.chest.grep_r, p.tally.chest.agi], [1, 1, 1], '통계: 진화한 횟수 (선택지에는 나오지 않는다)');
  assert.deepEqual([p.tally.offered.git_reset, p.tally.offered.grep_r, p.tally.offered.agi], [undefined, undefined, undefined]);
});

test('레벨업 선택지: 진화한 무기와 진화해서 없어진 재료 무기는 나오지 않는다 (빈 칸이 있어도)', () => {
  const { w, p } = quietWorld(303);
  const seen = new Set<UpgradeId>();
  for (let round = 0; round < 300; round++) {
    p.up = { monitoring: 1, debugger: 1, git_reset: 1 };
    p.offers = null;
    p.xp = p.xpNext = 5;
    w.gems.push({ id: w.nextId++, x: p.x, y: p.y, v: 1 });
    tick(w, []);
    for (const id of p.offers ?? []) seen.add(id);
  }
  for (const id of [...EVOLUTIONS.map((e) => e.id), 'canary', 'night_owl', 'console_log', 'rollback'] as const) assert.ok(!seen.has(id), `${id} 가 선택지에 나왔다`);
  assert.ok(seen.has('broadcast') && seen.has('test_coverage') && seen.has('deploy_prayer'), '다른 것(짝 패시브도)은 그대로 나온다');
});

test('레벨업 선택지: 진화 뒤에 남는 것을 다 올리면 선택지 대신 체력을 가득 채운다 (진화한 무기를 기다리며 멈추지 않는다)', () => {
  const { w, p } = quietWorld(304);
  p.up = {};
  // 진화한 무기 6개로 무기 칸이 가득, 패시브도 모두 최대 (진화는 9개라 칸 수만큼만)
  for (const e of EVOLUTIONS.slice(0, WEAPON_SLOTS)) p.up[e.id] = 1;
  for (const id of PASSIVE_IDS.slice(0, 6)) p.up[id] = maxOf(id);
  assert.equal(WEAPON_IDS.filter((id) => (p.up[id] ?? 0) > 0).length, WEAPON_SLOTS);
  p.hp = 10;
  p.xp = p.xpNext = 5;
  w.gems.push({ id: w.nextId++, x: p.x, y: p.y, v: 1 });
  const before = w.events.length;
  tick(w, []);
  assert.equal(p.offers, null);
  assert.equal(p.hp, maxHpOf(p), '체력이 가득 찬다');
  assert.equal(w.events.slice(before).filter((e) => e.type === 'refill').length, 1);
  // 선택지를 고르는 흐름도 그대로 (가짜 선택은 받지 않는다)
  assert.equal(pickOffer(w, p.id, 0), false);
});

test('디버거: 중단점에 맞은 버그는 잠깐 멈춘다. 보스는 멈추지 않는다', () => {
  const { w, p } = quietWorld(305);
  p.up = { debugger: 1 };
  const bug = enemy(9700, p.x + 40, p.y, 'bug');
  const boss = enemy(9701, p.x - 40, p.y, 'boss_bug');
  let shots = 0;
  for (let i = 0; i < 20 && !(bug.frozen > 0); i++) {
    tick(w, [bug, boss]);
    shots = Math.max(shots, w.shots.filter((s) => s.kind === 'breakpoint').length);
  }
  assert.ok(shots > 0, '중단점을 쏜다');
  assert.ok(bug.frozen > 0 && bug.frozen <= BREAKPOINT_FREEZE, `멈춤 ${bug.frozen}`);
  // 보스는 맞는 틱마다 봐도 한 번도 멈추지 않는다 (멈춤이 풀린 뒤에만 보면 놓친다)
  let bossHits = 0;
  let bossFrozen = 0;
  for (let i = 0; i < 20 * 5; i++) {
    // 보스는 제자리에 둔다 (다가오거나 밀려나 맞는 횟수가 들쭉날쭉하지 않게)
    boss.x = p.x - 40;
    boss.y = p.y;
    const hp = boss.hp;
    tick(w, [bug, boss]);
    if (boss.hp < hp) bossHits++;
    bossFrozen = Math.max(bossFrozen, boss.frozen);
  }
  assert.ok(bossHits >= 4, `보스도 맞는다 (${bossHits}번)`);
  assert.equal(bossFrozen, 0, '보스는 멈추지 않는다');
});

test('웹소켓: keep-alive 가 있으면 공이 끊이지 않는다 (처음 쏜 뒤 20초 동안 한 틱도 비지 않는다)', () => {
  const { w, p } = quietWorld(306);
  p.up = { websocket: 1, keep_alive: 1 };
  tick(w, []);
  let fewest = Infinity;
  for (let i = 0; i < 20 * 20; i++) {
    tick(w, []);
    fewest = Math.min(fewest, w.shots.filter((s) => s.kind === 'socket').length);
  }
  assert.ok(fewest >= 4, `가장 적을 때 ${fewest}개`);
  // 공은 주인 둘레의 상자 안에서 튕긴다 (핑퐁과 같다)
  for (const s of w.shots) assert.ok(Math.abs(s.x - p.x) < 260 && Math.abs(s.y - p.y) < 200, `공 ${s.x},${s.y}`);
});

test('금요일 배포: 첫 불은 내 발밑에, 나머지는 버그들 자리에. 불은 바닥 영역(fire)으로 한 번만 보낸다', () => {
  const { w, p } = quietWorld(307);
  p.up = { friday_deploy: 1 };
  const bugs = [enemy(9710, p.x + 80, p.y), enemy(9711, p.x, p.y - 90)];
  tick(w, bugs);
  const fires = w.zones.filter((z) => z.kind === 'fire');
  assert.equal(fires.length, 5);
  assert.ok(Math.hypot(fires[0]!.x - p.x, fires[0]!.y - p.y) < 3, '첫 불은 발밑');
  for (const z of fires.slice(1)) assert.ok(bugs.some((e) => Math.hypot(z.x - e.x, z.y - e.y) < 1), '나머지는 버그 자리');
  const snap = decodeSnapshot(encodeSnapshot(buildSnapshot(w, p.id, w.tick - 1)!));
  assert.equal(snap.z.filter((z) => ZONE_KINDS[z[1]!] === 'fire').length, 5, '스냅샷에 실린다');
  for (let i = 0; i < 10; i++) tick(w, bugs);
  assert.ok(bugs.every((e) => e.hp < 1e9), '불 위의 버그가 탄다');
});

test('rm -rf node_modules: 화면을 지워도 경험치와 아이템은 언제나 남고, 화면의 경험치를 모두 나에게 끌어당긴다', () => {
  const { w, p } = quietWorld(308);
  p.up = { rm_rf: 1 };
  // git clean 이면 지우는 쪽이 나올 난수 (남길 확률보다 크다)
  w.rng = () => 0.99;
  const bugs = [enemy(9720, p.x + 100, p.y, 'bug', 10), enemy(9721, p.x - 200, p.y, 'null_ptr', 28)];
  const far = enemy(9722, p.x + ENEMY_VIEW_RADIUS + 50, p.y, 'bug', 10);
  w.gems.push({ id: 9723, x: p.x + 150, y: p.y + 60, v: 3 });
  w.gems.push({ id: 9724, x: p.x + ENEMY_VIEW_RADIUS + 80, y: p.y, v: 3 });
  w.heals.push({ id: 9725, x: p.x - 60, y: p.y });
  tick(w, [...bugs, far]);
  assert.ok(bugs.every((e) => e.hp <= 0) && far.hp > 0, '화면 안만 지운다');
  assert.equal(w.heals.length, 1, '회복 아이템은 남는다');
  const near = w.gems.filter((g) => g.id !== 9724);
  assert.ok(near.length >= 3, `처치한 것처럼 경험치가 떨어진다 (${near.length})`);
  assert.ok(near.every((g) => g.to === p.id), '화면의 경험치는 모두 나에게 끌려온다');
  assert.equal(w.gems.find((g) => g.id === 9724)!.to, undefined, '화면 밖의 것은 그대로');
  const wipe = w.zones.find((z) => z.kind === 'wipe');
  assert.equal(wipe?.aux, 1, '초록 고리로 그린다');
  // 끌려와서 먹는다
  p.xpNext = 1e9;
  for (let i = 0; i < 20 * 4; i++) tick(w, []);
  assert.ok(p.xp >= 3 + 1 + 1, `먹은 경험치 ${p.xp}`);
});

/** 함께 하는 방: a 가 rm -rf 를 쓰고, b 는 멀리서 계속 움직인다 (고르지 않으므로 월드는 멈추지 않는다) */
function coopRmRf(seed: number): { w: World; a: Player; b: Player } {
  const w = createWorld(seed);
  w.tick = 1; // 첫 선물(1.2.0)은 첫 틱에만 놓인다: 땅에는 이 테스트가 놓은 경험치만 있게
  w.itemCd = 1e9;
  w.magnetCd = 1e9;
  const a = addPlayer(w, 'a');
  const b = addPlayer(w, 'b');
  b.x = a.x + 3000;
  b.up = {};
  b.xpNext = 1e9;
  a.up = { rm_rf: 1, npm_install: 1 };
  return { w, a, b };
}

test('rm -rf node_modules: 함께 하는 판에서 끌려오던 경험치는 내가 레벨업을 고르는 동안 그 자리에서 기다렸다가 마저 끌려온다', () => {
  const { w, a } = coopRmRf(320);
  a.xpNext = 3;
  const bugs = Array.from({ length: 20 }, (_, k) => enemy(9900 + k, a.x + Math.cos(k) * (60 + k * 10), a.y + Math.sin(k) * (60 + k * 10), 'bug', 1));
  tick(w, bugs);
  assert.ok(bugs.every((e) => e.hp <= 0), '화면의 버그를 지웠다');
  assert.ok(w.gems.length >= 20 && w.gems.every((g) => g.to === a.id && g.hold), '모두 나에게 끌려온다');
  const total = w.gems.reduce((n, g) => n + g.v, 0);
  // 받은 경험치 = 오른 레벨마다 필요했던 양 + 지금 모은 양 (1레벨의 필요량만 3 으로 바꿔 두었다)
  const gained = (): number => {
    let n = a.xp;
    for (let l = 1; l < a.level; l++) n += l === 1 ? 3 : xpForLevel(l);
    return n;
  };
  let choosing = 0;
  let frozen: string | null = null;
  for (let i = 0; i < 20 * 8; i++) {
    tick(w, []);
    assert.ok(!w.paused, '동료가 있으니 월드는 멈추지 않는다');
    if (!a.offers) {
      frozen = null;
      continue;
    }
    // 고르는 동안: 끌려오던 것은 놓이지도, 움직이지도, 먹히지도 않는다
    const now = JSON.stringify([w.gems.map((g) => [g.id, g.x, g.y, g.to, g.hold]), gained()]);
    if (frozen !== null) assert.equal(now, frozen, '고르는 동안 그대로 기다린다');
    frozen = now;
    if (++choosing % 20 === 0) pickOffer(w, a.id, 0);
  }
  assert.ok(choosing >= 20, `중간에 레벨업을 골랐다 (${choosing}틱)`);
  assert.equal(w.gems.length, 0, `모두 먹었다 (남은 것 ${w.gems.length})`);
  assert.ok(Math.abs(gained() - total) < 1e-6, `받은 경험치 ${gained()} = 끌려온 경험치 ${total}`);
});

test('rm -rf node_modules: 기다리던 경험치는 주인이 나가면 놓인다 (다른 사람이 평소처럼 줍고, 기다리게 하지 않는다)', () => {
  const { w, a, b } = coopRmRf(321);
  a.xpNext = 1;
  const bugs = Array.from({ length: 6 }, (_, k) => enemy(9950 + k, a.x + 80 + k * 20, a.y, 'bug', 1));
  tick(w, bugs);
  for (let i = 0; i < 20 && !a.offers; i++) tick(w, []);
  assert.ok(a.offers && w.gems.some((g) => g.hold), '레벨업을 고르는 동안 기다리는 것이 있다');
  // b 가 그 자리로 온다. a 는 나간다. c 는 멀리서 계속 움직인다 (b 가 고를 때 월드가 멈추지 않게)
  const c = addPlayer(w, 'c');
  c.x = a.x - 3000;
  c.up = {};
  c.xpNext = 1e9;
  b.x = a.x + 100;
  b.y = a.y;
  b.xpNext = 1e9;
  removePlayer(w, a.id);
  tick(w, []);
  assert.ok(w.gems.every((g) => !g.hold), '주인이 나가면 hold 도 지운다');
  assert.ok(w.gems.some((g) => g.to === b.id), '가까운 사람이 평소처럼 끈다');
  b.offers = ['coffee'];
  tick(w, []);
  assert.ok(w.gems.every((g) => g.to === undefined), 'b 가 고르는 동안에는 평소처럼 놓는다 (기다리는 것은 rm -rf 가 끈 것만)');
});

test('rm -rf node_modules: 땅이 가득한데 모두 기다리는 중이어도, 동료가 잡은 적은 그 자리에 경험치를 떨어뜨린다', () => {
  const { w, a, b } = coopRmRf(322);
  // 땅을 a 가 끄는(기다리는) 경험치로 가득 채운다
  w.gems = Array.from({ length: MAX_GEMS }, (_, k) => ({ id: 50_000 + k, x: a.x + 100 + (k % 20) * 5, y: a.y + Math.floor(k / 20) * 5, v: 1, to: a.id, sp: 120, hold: true as const }));
  a.offers = ['coffee'];
  const held = (): number => w.gems.filter((g) => g.to === a.id).reduce((n, g) => n + g.v, 0);
  b.up = { console_log: 8 };
  const victims = Array.from({ length: 5 }, (_, k) => enemy(9970 + k, b.x + 40, b.y + k * 3, 'bug', 1));
  for (let i = 0; i < 40 && victims.some((e) => e.hp > 0); i++) {
    for (const e of victims) if (e.hp > 0) [e.x, e.y] = [b.x + 40, b.y + (e.id - 9970) * 3];
    tick(w, victims);
    assert.ok(!w.paused);
  }
  assert.ok(victims.every((e) => e.hp <= 0), 'b 가 잡았다');
  // 잡은 만큼의 경험치가 b 쪽에 생긴다 (가득 찬 땅에서는 새로 떨어지는 것끼리 평소 규칙대로 합쳐진다) — b 가 이미 주운 것도 센다
  const fresh = w.gems.filter((g) => g.to !== a.id);
  assert.ok(fresh.length >= 1, '잡은 자리에 경험치가 떨어진다');
  assert.ok(fresh.every((g) => Math.hypot(g.x - b.x, g.y - b.y) < 80), '잡은 자리에');
  assert.equal(fresh.reduce((n, g) => n + g.v, 0) + b.xp, victims.length, '잡은 만큼');
  assert.equal(held(), MAX_GEMS, 'a 를 기다리던 경험치의 합은 그대로 (동료의 몫이 섞이지 않는다)');
  assert.ok(w.gems.length <= MAX_GEMS, '땅의 개수 상한은 그대로');
});

test('24시간 모니터링: 감시 새 한 마리가 쉬지 않고 돌며 0.25초마다 큰 폭탄 하나를 떨군다. 화면에는 그 한 마리만 보낸다', () => {
  const { w, p } = quietWorld(309);
  p.up = { canary: 8, night_owl: 8 };
  for (let i = 0; i < 5; i++) tick(w, []);
  const pets = { ...p.pets };
  // 보물상자에서 진화한 것처럼 재료를 빼고 진화한 무기를 넣는다
  p.up.monitoring = 1;
  delete p.up.canary;
  delete p.up.night_owl;
  const st = UPGRADES.monitoring.kind === 'weapon' ? UPGRADES.monitoring.base : null;
  assert.ok(st);
  let blasts = 0;
  let quiet = 0;
  let longest = 0;
  for (let i = 0; i < 20 * 10; i++) {
    tick(w, []);
    const now = w.zones.filter((z) => z.kind === 'blast' && z.born === w.tick);
    blasts += now.length;
    quiet = now.length > 0 ? 0 : quiet + 1;
    longest = Math.max(longest, quiet);
    for (const z of now) {
      assert.equal(z.r, st.area, '큰 폭탄 (반경 72)');
      assert.equal(z.aux, 1, '청록 폭발로 그린다');
      assert.ok(Math.abs(Math.hypot(z.x - p.x, z.y - p.y) - WATCH_ORBIT) < 1e-6, '새의 자리 (궤도 56) 에 떨군다');
    }
  }
  assert.equal(blasts, 40, `10초 동안 폭탄 ${blasts}개 (0.25초마다 하나)`);
  assert.ok(longest <= 5, `쉬는 틈이 없다 (가장 길게 쉰 틱 ${longest})`);
  assert.equal(p.pets.monitoring, pets.canary, '재료였던 카나리아의 id 를 이어 쓴다 (화면에서 끊기지 않게)');
  const snap = decodeSnapshot(encodeSnapshot(buildSnapshot(w, p.id)!));
  const birds = snap.s.filter((s) => ['canary', 'owl', 'watch'].includes(SHOT_KINDS[s[1]!]!));
  assert.equal(birds.length, 1, '새는 한 마리만 보낸다 (부엉이는 보내지 않는다)');
  assert.equal(SHOT_KINDS[birds[0]![1]!], 'watch');
  assert.equal(birds[0]![0], pets.canary);
  assert.ok(Math.abs(Math.hypot(birds[0]![2]! - p.x, birds[0]![3]! - p.y) - WATCH_ORBIT) < 0.5, '궤도 56');
  // 시계 방향으로 돈다 (화면 좌표는 y 가 아래로: 각도가 는다). 스냅샷 좌표는 0.1 단위라 각도에 0.002rad 쯤 오차가 있다
  const angle = (): number => {
    const row = buildSnapshot(w, p.id)!.s.find((s) => s[0] === pets.canary)!;
    return Math.atan2(row[3]! - p.y, row[2]! - p.x);
  };
  const a0 = angle();
  tick(w, []);
  const turn = (((angle() - a0) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
  assert.ok(Math.abs(turn - st.speed * DT) < 5e-3, `한 틱에 ${turn}rad (2.0rad/s, 시계 방향)`);
});

test('24시간 모니터링: 궤도(56)가 폭발 반경(72)보다 작아 몸에 붙은 버그는 폭탄마다 맞고, 닿는 거리(128) 밖은 맞지 않는다', () => {
  const { w, p } = quietWorld(312);
  p.up = { monitoring: 1 };
  const st = weaponOf('monitoring');
  const close = enemy(9740, p.x + 4, p.y);
  const edge = enemy(9741, p.x, p.y + WATCH_ORBIT + st.area - 8);
  const far = enemy(9742, p.x - (WATCH_ORBIT + st.area + ENEMIES.merge_conflict.r + 2), p.y);
  const all = [close, edge, far];
  const at: [number, number][] = all.map((e) => [e.x, e.y]);
  let volleys = 0;
  for (let i = 0; i < 20 * 10; i++) {
    // 밀려나도 그 자리에 다시 둔다. 붙어 있는 버그에 맞아 쓰러지지 않게 체력을 채운다
    for (const [k, e] of all.entries()) [e.x, e.y] = at[k]!;
    p.hp = 1e9;
    tick(w, all);
    volleys += w.zones.filter((z) => z.kind === 'blast' && z.born === w.tick).length;
  }
  assert.equal(volleys, 40);
  assert.equal(1e9 - close.hp, volleys * st.dmg, '몸에 붙은 버그는 폭탄마다 맞는다 (사각지대가 없다)');
  assert.ok(1e9 - edge.hp > 0 && 1e9 - edge.hp < volleys * st.dmg, '궤도 바깥 끝 쪽은 새가 가까이 올 때만 맞는다');
  assert.equal(far.hp, 1e9, '닿는 거리 밖');
});

test('24시간 모니터링: git fork 로 개수가 늘면 지나온 자리(0.5rad 뒤마다)에 폭탄을 더 떨군다', () => {
  const { w, p } = quietWorld(313);
  p.up = { monitoring: 1, git_fork: 2 };
  tick(w, []);
  const now = w.zones.filter((z) => z.kind === 'blast' && z.born === w.tick);
  assert.equal(now.length, 3, '1 + git fork 2');
  const ang = now.map((z) => Math.atan2(z.y - p.y, z.x - p.x));
  for (let i = 1; i < ang.length; i++) {
    const gap = (((ang[i - 1]! - ang[i]!) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
    assert.ok(Math.abs(gap - 0.5) < 1e-9, `${i}번째는 0.5rad 뒤 (${gap})`);
  }
  assert.deepEqual(Object.keys(p.pets), ['monitoring'], '처음부터 가졌으면 새 id 를 만든다');
});

test('24시간 모니터링: 보물상자에서 진화한 틱부터 감시 새가 카나리아의 id·각도를 이어받아 보이고, 곧바로 레벨업을 고르는 동안에도 보인다', () => {
  // 함께 하기: a 가 고르는 동안에도 동료(b) 때문에 월드가 돈다 (a 의 무기는 돌지 않는다)
  const w = createWorld(318);
  const a = addPlayer(w, 'a');
  const b = addPlayer(w, 'b');
  a.xpNext = 1e9;
  b.xpNext = 1e9;
  w.itemCd = 1e9;
  w.magnetCd = 1e9;
  a.up = { canary: 8, night_owl: 8 };
  for (let i = 0; i < 5; i++) tick(w, []);
  const id = a.pets.canary!;
  const row = (): number[] | undefined => buildSnapshot(w, b.id)!.s.find((s) => s[0] === id);
  const angle = (s: number[]): number => Math.atan2(s[3]! - a.y, s[2]! - a.x);
  const spin = (d: number): number => ((((d % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  // 진화하지 않았다면 이 틱에 카나리아가 있을 각도 (진화하는 틱의 무기는 이미 돌았다)
  const canaryNext = angle(row()!) + spin(effectiveStats(a, 'canary').speed * DT);
  // 보물상자와 레벨업 아이템을 한 틱에 함께 줍는다
  w.items.push({ id: w.nextId++, kind: 'chest', x: a.x, y: a.y, ttl: Infinity, chest: [1, 0, 0, 0] });
  w.items.push({ id: w.nextId++, kind: 'levelup', x: a.x, y: a.y, ttl: 60 });
  tick(w, []);
  assert.deepEqual(a.up, { monitoring: 1 }, '진화했다');
  assert.notEqual(a.offers, null, '곧바로 레벨업을 고른다');
  const now = row();
  assert.ok(now, '진화한 틱의 스냅샷에 새가 있다');
  assert.equal(SHOT_KINDS[now[1]!], 'watch');
  assert.equal(a.pets.monitoring, id, '카나리아의 id 를 이어 쓴다');
  assert.ok(Math.abs(Math.hypot(now[2]! - a.x, now[3]! - a.y) - WATCH_ORBIT) < 0.5, '궤도 56');
  assert.ok(Math.abs(spin(angle(now) - canaryNext)) < 5e-3, `카나리아가 있던 각도에서 이어 돈다 (${angle(now)} / ${canaryNext})`);
  // 고르는 동안(무기가 돌지 않는다)에도 새는 계속 보이고, 같은 빠르기로 돈다
  const before = angle(now);
  for (let i = 0; i < 40; i++) tick(w, []);
  assert.notEqual(a.offers, null, '아직 고르는 중');
  const later = row();
  assert.ok(later && SHOT_KINDS[later[1]!] === 'watch', '2초 뒤에도 새가 보인다');
  assert.ok(Math.abs(spin(angle(later) - before - effectiveStats(a, 'monitoring').speed * DT * 40)) < 5e-3, '2.0rad/s 로 돈다');
  // 폭탄도 새가 보이는 자리에 떨군다
  pickOffer(w, a.id, 0);
  assert.equal(a.offers, null);
  let bombs = 0;
  for (let i = 0; i < 10; i++) {
    tick(w, []);
    const bomb = w.zones.find((z) => z.kind === 'blast' && z.born === w.tick && z.aux === 1);
    if (!bomb) continue;
    bombs++;
    const at = row()!;
    assert.ok(Math.hypot(bomb.x - at[2]!, bomb.y - at[3]!) < 0.2, '새의 자리에 폭탄');
  }
  assert.ok(bombs >= 2, `폭탄 ${bombs}개`);
});

/** 진화한 무기의 능력치 (패시브 없음) */
const weaponOf = (id: 'monitoring' | 'flooding' | 'git_reset' | 'grep_r' | 'agi') => {
  const def = UPGRADES[id];
  assert.ok(def.kind === 'weapon');
  return def.base;
};

/** 패킷 플러딩 둘레에 놓는 적: 여덟 방향 × 여러 거리. 반경(234) + 고리 두께의 반(6) + 몸 바깥은 맞지 않는다 */
function floodRing(p: Player): { all: Enemy[]; inside: Enemy[]; outside: Enemy[]; place: () => void } {
  const st = weaponOf('flooding');
  const reach = st.speed * st.dur;
  const r = ENEMIES.merge_conflict.r;
  const dists = [0, 20, 60, 130, 200, reach + st.area + r - 1];
  const spots: [number, number][] = [];
  for (let k = 0; k < 8; k++) for (const d of dists) spots.push([Math.cos((k * Math.PI) / 4 + 0.2) * d, Math.sin((k * Math.PI) / 4 + 0.2) * d]);
  const out: [number, number][] = [0, 2, 4, 6].map((k) => [Math.cos((k * Math.PI) / 4) * (reach + st.area + r + 2), Math.sin((k * Math.PI) / 4) * (reach + st.area + r + 2)]);
  const x0 = p.x;
  const y0 = p.y;
  const inside = spots.map(([dx, dy], i) => enemy(9800 + i, x0 + dx, y0 + dy));
  const outside = out.map(([dx, dy], i) => enemy(9900 + i, x0 + dx, y0 + dy));
  const all = [...inside, ...outside];
  const pos = all.map((e): [number, number] => [e.x, e.y]);
  // 밀려나거나 다가와도 그 자리에 다시 둔다 (같은 자리에서 여러 틱 동안 띠 안에 있어도 한 번만 맞는지 보려고)
  const place = (): void => {
    for (const [k, e] of all.entries()) [e.x, e.y] = pos[k]!;
  };
  return { all, inside, outside, place };
}

test('패킷 플러딩: 내 자리에서 물결 하나가 퍼져, 모든 방향의 버그를 관통 제한 없이 물결마다 한 번씩 맞힌다', () => {
  const { w, p } = quietWorld(310);
  p.up = { flooding: 1 };
  const st = weaponOf('flooding');
  const { all, inside, outside, place } = floodRing(p);
  const lost = (e: Enemy): number => 1e9 - e.hp;
  // 물결이 지나간 뒤에 안쪽으로 들어온 버그 (그 물결에는 맞지 않는다)
  const late = enemy(9990, p.x - 20, p.y + 20);
  const lateAt: [number, number] = [late.x, late.y];
  const keep = (i: number): Enemy[] => (i >= 8 ? [...all, late] : all);
  // 한 물결 (쿨다운 1.2초보다 짧게): 생긴 틱부터 끝까지 퍼지는 데 0.9초
  for (let i = 0; i < 22; i++) {
    place();
    [late.x, late.y] = lateAt;
    p.hp = 1e9;
    tick(w, keep(i));
    assert.equal(w.shots.length, 0, '투사체를 만들지 않는다');
    if (i === 0) {
      const waves = w.zones.filter((z) => z.kind === 'wave');
      assert.equal(waves.length, 1, '물결 겹 수(3)만큼 따로 만들지 않고 하나로 판정한다');
      assert.deepEqual([waves[0]!.r, waves[0]!.aux, waves[0]!.dmg], [st.speed * st.dur, st.amount, st.dmg * st.amount], '반경 234, 겹 3, 피해 10 × 3');
    }
  }
  for (const e of inside) assert.equal(lost(e), st.dmg * st.amount, `거리 ${Math.round(Math.hypot(e.x - p.x, e.y - p.y))}: 한 번만 맞는다`);
  for (const e of outside) assert.equal(lost(e), 0, '반경 밖은 맞지 않는다');
  assert.equal(lost(late), 0, '물결이 지나간 뒤 안쪽으로 들어온 버그는 그 물결에 맞지 않는다');
  assert.equal(w.zones.filter((z) => z.kind === 'wave').length, 0, '다 퍼지면 사라진다');
  // 쿨다운(1.2초)마다 새 물결: 다시 한 번씩
  for (let i = 22; i < 24 + 20; i++) {
    place();
    [late.x, late.y] = lateAt;
    p.hp = 1e9;
    tick(w, keep(i));
  }
  for (const e of inside) assert.equal(lost(e), 2 * st.dmg * st.amount, '두 번째 물결');
  for (const e of outside) assert.equal(lost(e), 0);
  assert.equal(lost(late), st.dmg * st.amount, '다음 물결에는 맞는다');
});

test('패킷 플러딩: git fork 는 겹 수(피해 배수), 듀얼 모니터는 고리 두께. CDN·keep-alive 로 반경이 늘지 않는다', () => {
  const { w, p } = quietWorld(314);
  p.up = { flooding: 1, git_fork: 2, dual_monitor: 5, cdn: 5, keep_alive: 5 };
  const st = weaponOf('flooding');
  tick(w, []);
  const z = w.zones.find((z) => z.kind === 'wave')!;
  assert.deepEqual([z.r, z.aux, z.dmg, z.band], [st.speed * st.dur, 5, st.dmg * 5, st.area * 1.5]);
  assert.ok(Math.abs(z.ttl - st.dur) < 1e-9, '퍼지는 시간도 그대로');
});

test('패킷 플러딩: 고리 쪽으로 가장 빠른 적(월요일 아침, 틱마다 21px)만큼 빠르게 다가와도 건너뛰지 않고 한 번 맞는다', () => {
  const { w, p } = quietWorld(315);
  p.up = { flooding: 1 };
  const st = weaponOf('flooding');
  // 가장 빠른 적의 한 틱 이동 거리. 고리 앞도 틱마다 13px 나아가서, 마주 오면 한 틱에 34px 가까워진다
  const step = Math.max(...Object.values(ENEMIES).map((d) => d.speed)) * DT;
  assert.ok(step >= 20, `${step}px/틱`);
  // 몸이 가장 작은 버그 떼로, 출발 거리를 1px 씩 바꿔 고리 앞과 만나는 자리가 저마다 다르게 (어느 하나도 건너뛰면 안 된다)
  const runners = Array.from({ length: 40 }, (_, k) => enemy(9950 + k, p.x, p.y, 'bug_swarm'));
  const x0 = p.x;
  const y0 = p.y;
  for (let i = 0; i < 12; i++) {
    for (const [k, e] of runners.entries()) {
      const a = (k * Math.PI * 2) / runners.length;
      const d = 200 + k - step * i;
      [e.x, e.y] = [x0 + Math.cos(a) * d, y0 + Math.sin(a) * d];
    }
    p.hp = 1e9;
    tick(w, runners);
  }
  for (const e of runners) assert.equal(1e9 - e.hp, st.dmg * st.amount, `${e.id}: 한 번 맞는다`);
});

test('브로드캐스트·멀티캐스트: 재료 무기는 그대로 저마다 네 방향으로 패킷을 쏜다', () => {
  for (const [id, turn] of [['broadcast', 0], ['multicast', 1]] as const) {
    const { w, p } = quietWorld(316);
    p.up = { [id]: 1 };
    tick(w, []);
    const packets = w.shots.filter((s) => s.kind === 'packet');
    assert.equal(packets.length, 4, id);
    const dirs = new Set(packets.map((s) => Math.round((Math.atan2(s.vy, s.vx) / (Math.PI / 4) + 8) % 8)));
    assert.deepEqual([...dirs].sort(), [0, 2, 4, 6].map((d) => d + turn), id);
  }
});

/** 놓아 둔 자리에 다시 둔 채(밀려나도, 다가와도) 한 틱 */
function tickAt(w: World, p: Player, all: Enemy[], at: [number, number][]): void {
  for (const [k, e] of all.entries()) [e.x, e.y] = at[k]!;
  p.hp = 1e9;
  tick(w, all);
}

test('git reset --hard: 롤백 갈래·그림 그대로 부메랑 넷을 가장 가까운 버그 쪽으로 부채꼴로 던지고, 관통 제한 없이 벤다', () => {
  const { w, p } = quietWorld(330);
  p.up = { git_reset: 1 };
  const st = weaponOf('git_reset');
  const rollback8 = weaponStats('rollback', UPGRADES.rollback.max);
  // 오른쪽에 버그 하나: 가장 가까운 버그 쪽으로 던진다
  const bug = enemy(9600, p.x + 60, p.y);
  const at: [number, number][] = [[bug.x, bug.y]];
  tickAt(w, p, [bug], at);
  const shots = w.shots.filter((s) => s.w === 'git_reset');
  assert.equal(shots.length, st.amount, '부메랑 넷');
  for (const s of shots) {
    assert.equal(s.kind, 'rollback', '롤백의 그림을 그대로 쓴다 (새 투사체 종류가 없다)');
    // 움직임은 롤백과 같다: life 를 기준으로 오가고 그 1.5배 동안 남는다. 같은 적을 다시 맞히는 간격은 롤백과 같은 0.5초
    assert.deepEqual([s.r, s.rehit, s.life], [st.area, 0.5, st.dur]);
    assert.ok(Math.abs(s.ttl - (st.dur * 1.5 - DT)) < 1e-9);
    assert.ok(s.pierce >= 998, `관통 제한 없음 (${s.pierce})`);
  }
  const angles = shots.map((s) => Math.atan2(s.vy, s.vx)).sort((a, b) => a - b);
  assert.ok(Math.abs(angles.reduce((a, b) => a + b, 0) / angles.length) < 1e-9, '버그 쪽(오른쪽)을 가운데로 부채꼴');
  for (let i = 1; i < angles.length; i++) assert.ok(Math.abs(angles[i]! - angles[i - 1]! - 0.35) < 1e-9, '롤백과 같은 간격(0.35rad)');
  // 가운데 두 개가 같은 버그를 지나간다: 맞혀도 사라지지 않고 계속 날아간다
  for (let i = 0; i < 10; i++) tickAt(w, p, [bug], at);
  assert.ok(1e9 - bug.hp >= 2 * st.dmg, `두 개 이상에 맞았다 (${1e9 - bug.hp})`);
  assert.equal(w.shots.filter((s) => s.w === 'git_reset').length, st.amount, '맞힌 뒤에도 넷 다 남는다');
  // 롤백 최대 단계보다 많이, 세게, 크게, 빠르게
  assert.ok(st.amount > rollback8.amount && st.dmg > rollback8.dmg && st.area > rollback8.area && st.speed >= rollback8.speed);
});

test('git reset --hard: 치명타는 25% × 2배이고, 확률에 운(배포 기도)이 곱해진다 (서버의 보이는 난수로 판정)', () => {
  const { w, p } = quietWorld(331);
  const st = weaponOf('git_reset');
  const dmgWith = (prayer: number, roll: number): number => {
    p.up = { git_reset: 1, ...(prayer > 0 ? { deploy_prayer: prayer } : {}) };
    w.rng = () => roll;
    const e = enemy(9610, p.x + 50, p.y);
    hit(w, e, st.dmg, p, 'git_reset');
    return 1e9 - e.hp;
  };
  assert.equal(dmgWith(0, 0.24), st.dmg * 2, '25% 안: 두 배');
  assert.equal(dmgWith(0, 0.3), st.dmg, '25% 밖: 그대로');
  // 배포 기도 5단계: 운 ×1.75 → 43.75%
  assert.equal(dmgWith(5, 0.43), st.dmg * 2, '배포 기도로 치명타가 잦아진다');
  assert.equal(dmgWith(5, 0.45), st.dmg);
  // 재료인 롤백에는 치명타가 없다
  const e = enemy(9611, p.x + 50, p.y);
  w.rng = () => 0;
  hit(w, e, 5, p, 'rollback');
  assert.equal(1e9 - e.hp, 5);
});

test('grep -r: 정규표현식 갈래·그림 그대로 가장 가까운 버그 쪽으로 다섯을 나란히, 0.4초마다 쏜다. 하나가 여섯까지 꿰뚫는다 (관통 5)', () => {
  const { w, p } = quietWorld(332);
  p.up = { grep_r: 1, cdn: 1 };
  const st = weaponOf('grep_r');
  // 바라보는 쪽(오른쪽)과 반대인 왼쪽에 버그 일곱을 한 줄로: 그래도 가장 가까운 버그 쪽으로 쏜다
  // 몸이 큰 기술 부채로 30px 간격: 바깥 줄(12px 비켜남)도 한 틱(21px)에 건너뛰지 않고, 한 틱에 둘을 함께 맞히지 않는다
  const row = Array.from({ length: 7 }, (_, k) => enemy(9620 + k, p.x - 30 - k * 30, p.y, 'tech_debt'));
  const at = row.map((e): [number, number] => [e.x, e.y]);
  tickAt(w, p, row, at);
  const shots = w.shots.filter((s) => s.w === 'grep_r');
  assert.equal(shots.length, 5, '다섯을 한꺼번에');
  for (const s of shots) {
    assert.equal(s.kind, 'regex', '정규표현식의 그림을 그대로 쓴다');
    assert.ok(s.vx < 0 && Math.abs(s.vy) < 1e-9, '왼쪽(가장 가까운 버그 쪽)으로');
    assert.ok(Math.abs(Math.hypot(s.vx, s.vy) - st.speed * 1.1) < 1e-6, '짝인 CDN 으로 빨라진다');
    assert.equal(s.r, st.area);
  }
  // 나란히: 쏘는 쪽에 수직으로 6px 간격
  const ys = shots.map((s) => s.y - p.y).sort((a, b) => a - b);
  assert.deepEqual(ys.map((y) => Math.round(y)), [-12, -6, 0, 6, 12]);
  // 4초 동안 0.4초마다 (첫 틱 포함 10번), 일곱째 버그는 앞의 여섯에 막혀 맞지 않는다 (관통 5 = 여섯까지)
  let volleys = 1;
  for (let i = 1; i < 20 * 4; i++) {
    const before = new Set(w.shots.map((s) => s.id));
    tickAt(w, p, row, at);
    if (w.shots.some((s) => s.w === 'grep_r' && !before.has(s.id))) volleys++;
  }
  assert.equal(volleys, 10, `${volleys}번 쐈다`);
  for (const e of row.slice(0, 6)) assert.ok(e.hp < 1e9, `${e.id} 는 맞는다`);
  assert.equal(row[6]!.hp, 1e9, '일곱째는 맞지 않는다');
  // 버그가 없으면 바라보는 쪽으로 (정규표현식과 같다)
  const q = quietWorld(333);
  q.p.up = { grep_r: 1 };
  tick(q.w, []);
  assert.ok(q.w.shots.length === st.amount && q.w.shots.every((s) => s.vx > 0), '바라보는 쪽(오른쪽)으로');
});

test('AGI: AI 에이전트 갈래·그림 그대로 크고 느린 답 넷을 부채꼴로 쏜다. 하나가 일곱까지 꿰뚫는다 (관통 6)', () => {
  const { w, p } = quietWorld(334);
  p.up = { agi: 1, side_project: 1 };
  const st = weaponOf('agi');
  const row = Array.from({ length: 9 }, (_, k) => enemy(9640 + k, p.x + 30 + k * 20, p.y));
  const at = row.map((e): [number, number] => [e.x, e.y]);
  tickAt(w, p, row, at);
  const shots = w.shots.filter((s) => s.w === 'agi');
  assert.equal(shots.length, 4, '넷');
  for (const s of shots) {
    assert.equal(s.kind, 'ai', 'AI 에이전트의 그림을 그대로 쓴다 (새 투사체 종류가 없다)');
    assert.deepEqual([s.r, s.pierce], [10, 6], '판정 반경 10, 관통 6');
    assert.ok(Math.abs(Math.hypot(s.vx, s.vy) - st.speed) < 1e-6, '느리다 (160px/s)');
  }
  const snap = decodeSnapshot(encodeSnapshot(buildSnapshot(w, p.id)!));
  assert.equal(snap.s.filter((r) => SHOT_KINDS[r[1]!] === 'ai').length, st.amount, '화면에는 AI 에이전트의 그림으로');
  // 쿨다운(1.6초)보다 짧게: 첫 넷만 날아간다. 피해는 짝인 사이드 프로젝트의 피해량(+5%)까지
  for (let i = 0; i < 20 * 1.5; i++) tickAt(w, p, row, at);
  const dmg = effectiveStats(p, 'agi').dmg;
  assert.ok(Math.abs(dmg - st.dmg * 1.05) < 1e-9);
  for (const e of row.slice(0, 7)) assert.ok(Math.abs(1e9 - e.hp - dmg * st.amount) < 1e-6, `${e.id}: 넷에 모두 맞는다 (${1e9 - e.hp})`);
  for (const e of row.slice(7)) assert.equal(e.hp, 1e9, `${e.id}: 앞의 일곱에 막힌다`);
  // AI 에이전트 최대 단계보다 한 발이 세고(150 > 90), 느리다
  const ai8 = weaponStats('ai_agent', UPGRADES.ai_agent.max);
  assert.ok(st.dmg > ai8.dmg && st.speed < ai8.speed && st.pierce > ai8.pierce);
});

test('통신: 진화한 무기의 단계와 새 투사체(중단점, 웹소켓, 감시 새)·영역(물결)이 이진 스냅샷을 오간다', () => {
  const { w, p } = quietWorld(311);
  p.up = { debugger: 1, websocket: 1, flooding: 1, monitoring: 1, rm_rf: 1, friday_deploy: 1, git_reset: 1, grep_r: 1, agi: 1, keep_alive: 3, snapshot: 2 };
  const bug = enemy(9730, p.x + 30, p.y);
  tick(w, [bug]);
  const snap = buildSnapshot(w, p.id)!;
  const back = decodeSnapshot(encodeSnapshot(snap));
  assert.deepEqual(back.me.up, snap.me.up);
  // 0.4.0 의 진화 셋을 무기 뒤에 붙여 패시브의 자리가 밀렸다 (스냅샷 형식 9): 맨 뒤 패시브까지 그대로 읽힌다
  assert.deepEqual([back.me.up.git_reset, back.me.up.grep_r, back.me.up.agi, back.me.up.keep_alive, back.me.up.snapshot], [1, 1, 1, 3, 2]);
  const kinds = new Set(back.s.map((s) => SHOT_KINDS[s[1]!]));
  assert.ok(kinds.has('breakpoint') && kinds.has('socket') && kinds.has('watch'), [...kinds].join(','));
  // (AGI 는 겨눌 버그가 있어야 쏘는데 rm -rf 가 먼저 지웠다: AGI 의 그림은 AGI 테스트에서 본다)
  assert.ok(kinds.has('rollback') && kinds.has('regex'), `git reset --hard·grep -r 는 재료의 그림으로 (${[...kinds].join(',')})`);
  assert.ok(!kinds.has('canary') && !kinds.has('owl') && !kinds.has('packet'), '재료의 새와 패킷은 없다');
  // 진화한 무기의 투사체는 표시가 붙어 다르게 그린다 (재료 무기와 같은 그림을 쓰는 것: grep -r 의 regex 등)
  assert.ok(back.s.filter((s) => SHOT_KINDS[s[1]!] === 'regex' || SHOT_KINDS[s[1]!] === 'watch').every((s) => s[4] === 1), '진화 표시');
  // 물결: 생긴 틱에 한 번, 다른 영역과 같은 여덟 칸만 (맞은 적의 기억·고리 두께는 서버에만 있다)
  const wave = snap.z.filter((z) => ZONE_KINDS[z[1]!] === 'wave');
  assert.equal(wave.length, 1);
  assert.equal(wave[0]!.length, 8);
  const got = back.z.find((z) => ZONE_KINDS[z[1]!] === 'wave')!;
  assert.deepEqual([got[0], got[1], ...got.slice(4)], [wave[0]![0], wave[0]![1], ...wave[0]!.slice(4)]);
  assert.ok(Math.abs(got[2]! - wave[0]![2]!) < 0.1 && Math.abs(got[3]! - wave[0]![3]!) < 0.1, '자리');
  assert.deepEqual(wave[0]!.slice(4), [234, 3, 18, 1], '반경, 겹 수, 남는 틱 (퍼지는 0.9초), 진화한 무기의 것');
  tick(w, [bug]);
  assert.ok(!buildSnapshot(w, p.id)!.z.some((z) => ZONE_KINDS[z[1]!] === 'wave'), '다음 스냅샷에는 다시 싣지 않는다');
});

test('순위표에 남기는 아이템: 진화한 무기도 1단계로 남고 다시 읽힌다', () => {
  const up = { debugger: 1, monitoring: 1, test_coverage: 3 };
  const items = upgradesOf(up);
  assert.deepEqual(items, [
    { id: 'debugger', level: 1 },
    { id: 'monitoring', level: 1 },
    { id: 'test_coverage', level: 3 },
  ]);
  assert.deepEqual(ownedUpgrades(JSON.parse(JSON.stringify(items))), items);
  // 진화한 무기의 단계는 1 뿐이다
  assert.deepEqual(ownedUpgrades([{ id: 'debugger', level: 2 }]), []);
  assert.ok(UPGRADE_IDS.every((id) => UPGRADES[id].max >= 1));
});

/* ───────────── 0.6.0 에 더한 진화 일곱 ───────────── */

const EVOLUTIONS_060: [UpgradeId, UpgradeId, UpgradeId][] = [
  ['copy_paste', 'ctrl_x', 'stack_overflow'],
  ['taocp', 'brick_book', 'dark_mode'],
  ['hmr', 'hot_reload', 'mech_keyboard'],
  ['wfh', 'keyboard_cat', 'work_life'],
  ['doomscroll', 'infinite_scroll', 'dual_monitor'],
  ['absolute_zero', 'code_freeze', 'coffee'],
  ['fork_bomb', 'logic_bomb', 'git_fork'],
];

test('0.6.0 진화: 재료 무기 최대 단계 + 짝 패시브로 보물상자를 열면 바뀐다. 재료는 빠지고 짝 패시브는 남는다', () => {
  for (const [k, [id, from, pair]] of EVOLUTIONS_060.entries()) {
    const { w, p } = quietWorld(340 + k);
    p.up = { [from]: maxOf(from), [pair]: 1 };
    const items = openChestHere(w, p);
    assert.deepEqual(items, [id], id);
    assert.equal(p.up[id], 1, id);
    assert.equal(p.up[from] ?? 0, 0, `${id}: 재료 ${from} 는 빠진다`);
    assert.equal(p.up[pair], 1, `${id}: 짝 ${pair} 는 남는다`);
    assert.ok(evolvedAway(p.up, from), `${from} 는 그 판에서 다시 나오지 않는다`);
  }
});

test('0.6.0 진화: 재료 무기의 그림을 그대로 쓴다 (새 투사체·영역 종류가 없다)', () => {
  const kinds: Partial<Record<UpgradeId, string>> = { taocp: 'book', wfh: 'cat', fork_bomb: 'bomb' };
  for (const [k, [id]] of EVOLUTIONS_060.entries()) {
    const want = kinds[id];
    if (!want) continue;
    const { w, p } = quietWorld(350 + k);
    p.up = { [id]: 1 };
    const bug = enemy(9800 + k, p.x + 40, p.y);
    tickAt(w, p, [bug], [[bug.x, bug.y]]);
    const shots = w.shots.filter((s) => s.w === id);
    assert.ok(shots.length > 0 && shots.every((s) => s.kind === want), `${id}: ${shots.map((s) => s.kind).join(',')}`);
  }
  const zoneKind = (id: UpgradeId, want: string, seed: number): void => {
    const { w, p } = quietWorld(seed);
    p.up = { [id]: 1 };
    const bug = enemy(9810, p.x + 40, p.y);
    tickAt(w, p, [bug], [[bug.x, bug.y]]);
    assert.ok(w.zones.some((z) => z.kind === want), `${id}: ${w.zones.map((z) => z.kind).join(',')}`);
  };
  zoneKind('copy_paste', 'slash', 360);
  zoneKind('hmr', 'bolt', 361);
  zoneKind('doomscroll', 'band', 362);
  zoneKind('absolute_zero', 'beam', 363);
});

test('복붙 코딩: Ctrl+X 처럼 양옆을 자르되 네 줄로, 길이 96 까지 닿는다', () => {
  const { w, p } = quietWorld(364);
  p.up = { copy_paste: 1 };
  const right = enemy(9820, p.x + 90, p.y);
  const left = enemy(9821, p.x - 90, p.y);
  const far = enemy(9822, p.x + 130, p.y);
  tickAt(w, p, [right, left, far], [[right.x, right.y], [left.x, left.y], [far.x, far.y]]);
  assert.ok(right.hp < 1e9 && left.hp < 1e9, '양옆');
  assert.equal(far.hp, 1e9, '길이 밖');
  assert.equal(w.zones.filter((z) => z.kind === 'slash').length, 4, '네 줄');
});

test('둠스크롤링: 무한 스크롤보다 띠가 길다 (위아래 180 까지. 무한 스크롤은 120)', () => {
  for (const [id, hits] of [['doomscroll', true], ['infinite_scroll', false]] as const) {
    const { w, p } = quietWorld(id === 'doomscroll' ? 365 : 366);
    p.up = { [id]: id === 'doomscroll' ? 1 : 8 };
    const bug = enemy(9830, p.x, p.y - 160);
    tickAt(w, p, [bug], [[bug.x, bug.y]]);
    const band = w.zones.find((z) => z.kind === 'band')!;
    assert.equal(band.aux, id === 'doomscroll' ? 90 : 60, '화면에 보내는 높이/4');
    assert.equal(bug.hp < 1e9, hits, `${id}: 160 위의 버그`);
  }
});

test('절대 영도: 코드 프리즈처럼 시곗바늘로 돌되 광선 셋이 120도씩 벌어져 함께 돈다. 닿는 버그는 다치고 언다', () => {
  for (const [id, frozen] of [['absolute_zero', 3], ['code_freeze', 1]] as const) {
    const { w, p } = quietWorld(id === 'absolute_zero' ? 367 : 368);
    p.up = { [id]: id === 'absolute_zero' ? 1 : 7 };
    // 첫 광선은 12시에서 30도 돈 1시 방향(-60도). 셋이면 5시(60도)와 9시(180도)도
    const at: [number, number][] = [-60, 60, 180].map((deg) => {
      const a = (deg * Math.PI) / 180;
      return [p.x + Math.cos(a) * 80, p.y + Math.sin(a) * 80];
    });
    const bugs = at.map(([x, y], k) => enemy(9840 + k, x, y));
    tickAt(w, p, bugs, at);
    assert.equal(bugs.filter((e) => e.frozen > 0).length, frozen, `${id}: 언 버그`);
    assert.equal(bugs.filter((e) => e.hp < 1e9).length, frozen, `${id}: 다친 버그`);
    assert.equal(w.zones.filter((z) => z.kind === 'beam').length, frozen, `${id}: 광선 그림`);
  }
});

test('포크 폭탄: 멀티스레드처럼 쏘되 스레드마다 무작위 버그를 따로 골라, 여러 쪽으로 쏟아낸다', () => {
  const spread = (id: 'fork_bomb' | 'logic_bomb', seed: number): number => {
    const { w, p } = quietWorld(seed);
    p.up = { [id]: id === 'fork_bomb' ? 1 : 6 };
    // 여덟 방향에 버그 하나씩
    const at: [number, number][] = Array.from({ length: 8 }, (_, k) => [p.x + Math.cos((k * Math.PI) / 4) * 90, p.y + Math.sin((k * Math.PI) / 4) * 90]);
    const bugs = at.map(([x, y], k) => enemy(9850 + k, x, y));
    tickAt(w, p, bugs, at);
    const dirs = new Set(w.shots.filter((s) => s.w === id).map((s) => Math.round(Math.atan2(s.vy, s.vx) * 4)));
    return dirs.size;
  };
  assert.ok(spread('fork_bomb', 369) >= 3, '여러 쪽으로');
  assert.ok(spread('logic_bomb', 370) <= 2, '멀티스레드는 한 버그 쪽으로만');
});

test('통신: 0.6.0 의 진화 무기와 그 뒤로 밀린 패시브의 단계가 이진 스냅샷을 오간다', () => {
  const { w, p } = quietWorld(371);
  p.up = { copy_paste: 1, taocp: 1, hmr: 1, wfh: 1, doomscroll: 1, absolute_zero: 1, coffee: 3, snapshot: 2 };
  tick(w, []);
  const snap = buildSnapshot(w, p.id)!;
  const back = decodeSnapshot(encodeSnapshot(snap));
  assert.deepEqual(back.me.up, snap.me.up);
  assert.deepEqual([back.me.up.copy_paste, back.me.up.absolute_zero, back.me.up.coffee, back.me.up.snapshot], [1, 1, 3, 2]);
});

/* ───────────── 1.1.0 에 더한 진화 다섯 ───────────── */

/** 저장된 재료(최대 단계)와 짝으로 상자를 열어 진화시킨다 */
function evolveHere(w: World, p: Player, id: UpgradeId): void {
  const e = evolutionOf(id)!;
  for (const f of e.from) p.up[f] = maxOf(f);
  if (e.with) p.up[e.with] ??= 1;
  assert.deepEqual(openChestHere(w, p), [id]);
  for (const f of e.from) assert.equal(p.up[f], undefined, `재료 ${f} 는 빠진다`);
}

test('코드 리뷰: 오리 일곱이 쉬지 않고 돈다. git fork 를 모아도 일곱이고 (스냅샷은 7 까지), 같은 버그는 쿨다운마다 다시 때린다', () => {
  const { w, p } = quietWorld(401);
  p.up = {};
  evolveHere(w, p, 'code_review');
  assert.equal(duckState(p).n, 7, '진화한 틱부터 돈다 (러버덕이 쉬던 중이어도)');
  p.up.git_fork = 2;
  let rested = 0;
  // 러버덕의 주기(6.5초)보다 길게
  for (let i = 0; i < 20 * 15; i++) {
    tick(w, []);
    if (duckState(p).n !== 7) rested++;
  }
  assert.equal(rested, 0, '쉬는 틱이 없다');
  const row = decodeSnapshot(encodeSnapshot(buildSnapshot(w, p.id)!)).p[0]!;
  assert.equal(row[6], 7, '스냅샷의 3비트에 들어간다');
  // 재료(러버덕 8단계)는 git fork 를 모아도 여섯이라, 일곱이면 코드 리뷰다 (화면이 이것으로 구분한다)
  assert.equal(weaponStats('rubber_duck', 8).amount + 2, 6);

  // 궤도 위에 세워 둔 버그: 오리 한 마리가 같은 버그를 다시 때리기까지 쿨다운(1.7초)이 지나야 한다
  p.up = { code_review: 1 };
  const st = effectiveStats(p, 'code_review');
  const bug = enemy(9860, p.x + st.area, p.y);
  let hits = 0;
  const N = 20 * 20;
  for (let i = 0; i < N; i++) {
    const hp = bug.hp;
    tickAt(w, p, [bug], [[p.x + st.area, p.y]]);
    if (bug.hp < hp) hits += Math.round((hp - bug.hp) / st.dmg);
  }
  // 바깥 궤도의 오리는 넷(0, 2, 4, 6번)이다
  assert.ok(hits >= 20, `20초 동안 ${hits}번`);
  assert.ok(hits <= 4 * Math.ceil((N * DT) / st.cd), `20초 동안 ${hits}번: 오리 넷이 저마다 1.7초에 한 번까지`);
});

test('방해 금지 모드: 방화벽보다 넓게 태우고, 넉백·빙결 저항을 깎는 것은 방화벽과 똑같다 (보스를 더 잘 밀지 않는다)', () => {
  const { w, p } = quietWorld(402);
  const burn = (up: Partial<Record<UpgradeId, number>>, d: number): Enemy => {
    p.up = up;
    const e = enemy(9861, p.x + d, p.y, 'god_class');
    e.resFreeze = 1.1;
    e.kbTaken = 0;
    w.time += 100; // 잠금이 풀리게
    tickAt(w, p, [e], [[p.x + d, p.y]]);
    return e;
  };
  const far = 85;
  assert.equal(burn({ firewall: 8 }, far).hp, 1e9, '방화벽은 여기까지 닿지 않는다');
  const quiet = burn({ do_not_disturb: 1 }, far);
  assert.ok(quiet.hp < 1e9, '더 넓다');
  const wall = burn({ firewall: 8 }, 30);
  assert.deepEqual([quiet.kbTaken, quiet.resFreeze.toFixed(2)], [wall.kbTaken, wall.resFreeze.toFixed(2)], '한 번 태울 때 깎는 양이 같다');
  assert.ok(weaponStats('do_not_disturb', 1).cd >= weaponStats('firewall', 8).cd, '방화벽보다 자주 깎지 않는다');
  // 월요일 아침은 약해지지 않는다 (방화벽과 같다)
  p.up = { do_not_disturb: 1 };
  p.shield = 1e9;
  const reaper = enemy(9862, p.x + 40, p.y, 'monday');
  reaper.kbTaken = -0.5;
  reaper.resFreeze = 1.1;
  for (let i = 0; i < 20 * 5; i++) tickAt(w, p, [reaper], [[p.x + 40, p.y]]);
  assert.deepEqual([reaper.kbTaken, reaper.resFreeze], [-0.5, 1.1]);
  assert.equal(auraRadius(p), weaponStats('do_not_disturb', 1).area);
});

test('방해 금지 모드: 태우면 체력이 조금 차되, 버그가 아무리 많아도 1초에 정해진 만큼까지만. 최대 체력을 넘지 않고, 방화벽은 채우지 않는다', () => {
  const heal = (id: UpgradeId, bugs: number, seconds: number, hp = 10, keyboard = 0): { got: number; best: number } => {
    const { w, p } = quietWorld(403);
    p.up = { [id]: maxOf(id), mech_keyboard: keyboard };
    const list = Array.from({ length: bugs }, (_, k) => enemy(9870 + k, p.x, p.y, 'bug_red'));
    const at: [number, number][] = list.map((_, k) => [p.x + Math.cos(k) * 45, p.y + Math.sin(k) * 45]);
    p.hp = hp;
    const log = [p.hp];
    for (let i = 0; i < seconds * 20; i++) {
      for (const [k, e] of list.entries()) [e.x, e.y] = at[k]!;
      tick(w, list);
      log.push(p.hp);
    }
    let best = 0;
    for (let i = 20; i < log.length; i++) best = Math.max(best, log[i]! - log[i - 20]!);
    return { got: log[log.length - 1]! - hp, best };
  };
  const one = heal('do_not_disturb', 1, 10);
  // 쿨다운(1초)마다 한 번 태운다: 10초에 열 번 안팎
  assert.ok(one.got > DND_HEAL_PER_BURN * 8 && one.got <= DND_HEAL_PER_BURN * 11 + 1e-9, `한 마리: 10초에 ${one.got.toFixed(2)}`);
  // 기계식 키보드로 더 자주(0.6초마다) 태워도 마찬가지다
  const crowd = heal('do_not_disturb', 80, 10, 10, 5);
  assert.ok(crowd.got > DND_HEAL_PER_SECOND * 9, `여든 마리: 10초에 ${crowd.got.toFixed(2)}`);
  assert.ok(crowd.best <= DND_HEAL_PER_SECOND + 1e-6, `어느 1초를 재도 상한 안이다 (${crowd.best.toFixed(3)})`);
  assert.equal(heal('firewall', 80, 5).got, 0, '방화벽은 채우지 않는다');
  assert.ok(heal('do_not_disturb', 80, 5, 99.5).got <= 0.5 + 1e-9, '최대 체력까지만');
});

test('잔디 심기: 걸은 자리의 칸마다 하나씩 심고, 자랄수록 세지며, 멈춰도 날아가지 않는다. 이미 있던 발자국은 제 시간만큼 남는다', () => {
  const { w, p } = quietWorld(404);
  p.up = { commit_history: 8, side_project: 1 };
  setInput(w, p.id, 1, 0);
  for (let i = 0; i < 20; i++) tick(w, []);
  const prints = w.zones.filter((z) => z.w === 'commit_history' && z.ttl > 0).length;
  assert.ok(prints > 0);
  evolveHere(w, p, 'grass');
  assert.ok(w.zones.filter((z) => z.w === 'commit_history' && z.ttl > 0).length > 0, '진화해도 땅의 발자국은 바로 없어지지 않는다');
  for (let i = 0; i < 20 * 3; i++) tick(w, []);
  const grass = w.zones.filter((z) => z.w === 'grass');
  assert.ok(grass.length >= 12, `${grass.length}칸`);
  assert.ok(grass.every((z) => z.kind === 'trail'), '발자국과 같은 영역 종류 (통신 형식은 그대로)');
  const cell = effectiveStats(p, 'grass').area * GRASS_CELL;
  // 칸에 맞춰 심고, 한 칸에 하나다
  const keys = new Set(grass.map((z) => `${Math.round(z.x / cell - 0.5)},${Math.round(z.y / cell - 0.5)}`));
  assert.equal(keys.size, grass.length, '한 칸에 하나');
  for (const z of grass) assert.ok(Math.abs(z.x / cell - 0.5 - Math.round(z.x / cell - 0.5)) < 1e-6, '줄이 맞는다');
  assert.ok(decodeSnapshot(encodeSnapshot(buildSnapshot(w, p.id, w.tick - 20)!)).z.some((z) => ZONE_KINDS[z[1]] === 'trail' && z[7] === 1), '화면에는 진화한 발자국으로 간다');
  // 멈춰도 날리지 않는다
  setInput(w, p.id, 0, 0);
  const before = grass.length;
  tick(w, []);
  assert.equal(w.shots.length, 0, '날아가는 커밋이 없다');
  assert.ok(w.zones.filter((z) => z.w === 'grass' && z.ttl > 0).length >= before - 3, '그 자리에 남는다');

  // 자란 만큼 세다: 갓 심은 것과 다 자란 것
  const plot = w.zones.filter((z) => z.w === 'grass').at(-1)!;
  const dmgAt = (age: number): number => {
    plot.born = w.tick + 1 - Math.round(age / DT);
    plot.ttl = 1;
    w.zones = [plot];
    const bug = enemy(w.nextId++, plot.x, plot.y);
    tick(w, [bug]);
    return 1e9 - bug.hp;
  };
  const base = effectiveStats(p, 'grass').dmg;
  assert.ok(Math.abs(dmgAt(0) - base) < 1e-6, '갓 심은 잔디');
  assert.ok(Math.abs(dmgAt(GRASS_STAGE_SECONDS) - base * (1 + GRASS_GROWTH)) < 1e-6, '한 단계');
  assert.ok(Math.abs(dmgAt(60) - base * (1 + GRASS_GROWTH * (GRASS_STAGES - 1))) < 1e-6, '다 자라면 더 세지지 않는다');
});

test('잔디 심기: 한 자리를 맴돌아도 겹쳐 심지 않고, 한 사람 45칸·넷이면 30칸까지라 방의 영역 상한에 다른 무기의 자리가 남는다', () => {
  for (const [people, most] of [[1, 45], [2, 45], [4, 30]] as const) {
    const w = createWorld(405);
    w.tick = 1; // 첫 선물(1.2.0)을 주워 레벨업으로 멈추지 않게
    w.itemCd = w.magnetCd = 1e9;
    const ps = Array.from({ length: people }, (_, i) => addPlayer(w, `p${i}`));
    for (const [i, p] of ps.entries()) {
      p.up = { grass: 1, git_fork: 2, keep_alive: 5, mech_keyboard: 5, coffee: 5 };
      p.x = i * 2000;
      setInput(w, p.id, 1, 0);
    }
    const peak = ps.map(() => 0);
    let zones = 0;
    for (let i = 0; i < 20 * 12; i++) {
      tick(w, []);
      for (const [k, p] of ps.entries()) peak[k] = Math.max(peak[k]!, w.zones.filter((z) => z.owner === p.id && z.ttl > 0).length);
      zones = Math.max(zones, w.zones.filter((z) => z.ttl > 0).length);
    }
    for (const n of peak) assert.equal(n, most, `${people}명: 한 사람 ${n}칸`);
    assert.ok(zones <= 120, `${people}명: 방 전체 ${zones}칸 (상한 200 가운데 80칸은 다른 무기의 자리)`);
  }
  // 제자리에서 맴돈다: 같은 칸에 두 번 심지 않는다
  const { w, p } = quietWorld(406);
  p.up = { grass: 1, git_fork: 2 };
  for (let i = 0; i < 20 * 6; i++) {
    setInput(w, p.id, Math.cos(i / 4), Math.sin(i / 4));
    tick(w, []);
    const live = w.zones.filter((z) => z.ttl > 0);
    const cell = effectiveStats(p, 'grass').area * GRASS_CELL;
    for (const [k, a] of live.entries()) for (const b of live.slice(k + 1)) assert.ok(Math.abs(a.x - b.x) > cell / 2 || Math.abs(a.y - b.y) > cell / 2, '겹친 칸');
  }
});

/** 버그 하나에 계속 붙어 있을 때, seconds 동안 맞을 수 있는(무적도 방패도 아닌) 틱의 비율과 가장 오래 무적인 시간 */
function guardUptime(up: Partial<Record<UpgradeId, number>>, seconds: number, char: (typeof CHARACTER_IDS)[number]): { open: number; longest: number; hurt: number } {
  const { w, p } = quietWorld(407);
  p.char = char;
  p.up = { ...up };
  // 처음 3분은 맞은 뒤의 무적이 길다: 그 뒤의 규칙으로 잰다
  w.tick = EARLY_TIME / DT;
  p.adrNo = ADR_TIMES.length;
  let hurt = 0;
  let safe = 0;
  let longest = 0;
  let open = 0;
  const N = seconds * 20;
  for (let i = 0; i < N; i++) {
    p.hp = 1000;
    const e = enemy(w.nextId++, p.x + 2, p.y, 'bug');
    tick(w, [e]);
    if (p.hp < 1000) {
      hurt++;
      safe = 0;
    } else safe++;
    longest = Math.max(longest, safe * DT);
    if (p.iframe <= INVULN_SECONDS && p.charges === 0) open++;
  }
  return { open: open / N, longest, hurt };
}

test('보안 키: 방패 다섯이 2단계 인증보다 빨리 차고 둘레를 더 넓고 세게 쳐낸다. 진화하면 방패가 바로 가득 찬다', () => {
  const { w, p } = quietWorld(408);
  p.up = { two_factor: 7, mech_keyboard: 1 };
  tick(w, []);
  assert.equal(p.charges, 3);
  p.charges = 1;
  evolveHere(w, p, 'security_key');
  assert.equal(p.charges, 5, '남은 방패와 상관없이 가득');
  assert.equal(p.cd.security_key, effectiveStats(p, 'security_key').cd, '다 쓴 뒤에야 쿨다운이 흐르기 시작한다');
  const [key, twoFa] = [weaponStats('security_key', 1), weaponStats('two_factor', 7)];
  assert.ok(key.amount > twoFa.amount && key.cd < twoFa.cd && key.area > twoFa.area && key.dmg > twoFa.dmg);
  assert.ok(key.dur <= twoFa.dur, '방패 하나의 무적은 더 길지 않다');
  // 막으면 둘레를 쳐낸다 (2단계 인증은 닿지 않는 60)
  const near = enemy(9880, p.x + 60, p.y);
  const toucher = enemy(9881, p.x + 2, p.y);
  near.kbTaken = 1;
  w.enemies = [near, toucher];
  p.iframe = 0;
  tick(w, [near, toucher]);
  assert.equal(p.charges, 4, '하나를 썼다');
  assert.ok(near.hp < 1e9 && near.kbTime > 0, '60 밖의 버그도 맞고 밀린다');
  assert.ok(p.iframe > INVULN_SECONDS && p.iframe <= key.dur + 1e-9);
  assert.equal(decodeSnapshot(encodeSnapshot(buildSnapshot(w, p.id)!)).p[0]![11], 4, '방패 수가 3 보다 커도 화면에 간다');
});

test('보안 키: 기계식 키보드를 모두 모으고 쿨다운이 짧은 캐릭터여도 무적이 끊기지 않고 이어지지 않는다', () => {
  for (const char of CHARACTER_IDS) {
    const g = guardUptime({ security_key: 1, mech_keyboard: 5, keep_alive: 5, git_fork: 2 }, 60, char);
    const st = effectiveStats({ up: { security_key: 1, mech_keyboard: 5, keep_alive: 5, git_fork: 2 }, char }, 'security_key');
    // 방패를 다 쓴 뒤 다시 찰 때까지의 쿨다운이 마지막 방패의 무적보다 1초 넘게 길다
    assert.ok(st.cd > st.dur + 1, `${char}: 쿨다운 ${st.cd.toFixed(2)} 무적 ${st.dur}`);
    assert.ok(g.hurt >= 30, `${char}: 계속 붙어 있으면 1분에 ${g.hurt}번 맞는다`);
    assert.ok(g.longest <= st.amount * st.dur + 0.5, `${char}: 가장 길게 안 맞은 시간 ${g.longest.toFixed(2)}초`);
  }
});

test('해커톤: 스프린트에서 걸어 온 시간이 이어지고, 걸을수록 더 빨리 더 많이 세진다 (상한까지). 양옆을 고르게 벤다', () => {
  const { w, p } = quietWorld(409);
  p.up = { sprint: 8 };
  setInput(w, p.id, 1, 0);
  for (let i = 0; i < 20 * 5; i++) tick(w, []);
  const walked = p.moveTime;
  assert.ok(walked > 4.9);
  evolveHere(w, p, 'hackathon');
  assert.ok(p.moveTime > walked, '걸은 시간은 진화해도 0 으로 돌아가지 않는다');
  delete p.up.coffee;
  w.rng = () => 0.999; // 치명타 없이
  /** 걸은 시간이 t 일 때 오른쪽·왼쪽의 버그가 한 번에 입는 피해 (가운데 줄만 닿게 작은 버그) */
  const swing = (t: number): [number, number] => {
    p.cd.hackathon = 0;
    p.moveTime = t;
    const pair = [enemy(w.nextId++, 0, 0, 'todo_swarm'), enemy(w.nextId++, 0, 0, 'todo_swarm')];
    w.enemies = pair;
    pair[0]!.x = p.x + 60;
    pair[1]!.x = p.x - 60;
    for (const e of pair) {
      e.y = p.y;
      e.spd = 0;
    }
    tick(w, pair);
    return [1e9 - pair[0]!.hp, 1e9 - pair[1]!.hp];
  };
  const st = effectiveStats(p, 'hackathon');
  const lines = (dmg: number, bonus: number): number => dmg / (st.dmg + bonus);
  const [r0, l0] = swing(0);
  assert.ok(r0 > 0 && Math.abs(r0 - l0) < 1e-6, `양옆이 같다 (${r0}, ${l0})`);
  const k = lines(r0, HACKATHON_BONUS_RATE * DT);
  assert.ok(Math.abs(k - Math.round(k)) < 1e-6, `줄 수 ${k}`);
  const [r10] = swing(10);
  assert.ok(Math.abs(lines(r10, HACKATHON_BONUS_RATE * (10 + DT)) - k) < 1e-6, `10초 걸으면 +${HACKATHON_BONUS_RATE * 10}`);
  const [rMax] = swing(1000);
  assert.ok(Math.abs(lines(rMax, HACKATHON_BONUS_MAX) - k) < 1e-6, '상한');
  // 멈추면 처음부터
  setInput(w, p.id, 0, 0);
  tick(w, []);
  assert.equal(p.moveTime, 0);
  // 재료보다 자주, 길게. 걸어서 더해지는 상한도 크다
  const old = weaponStats('sprint', 8);
  assert.ok(st.cd < old.cd && st.area > old.area && st.dmg > old.dmg && HACKATHON_BONUS_MAX > 40);
  // 화면이 복붙 코딩의 베기와 구분하게 추가 값의 맨 아래 비트를 켠다 (각도는 그대로: 0 과 128)
  const aux = new Set(w.zones.filter((z) => z.w === 'hackathon').map((z) => z.aux));
  for (const a of aux) assert.ok(a === 1 || a === 129, `추가 값 ${a}`);
});

test('통신: 1.1.0 의 진화 무기와 그 뒤로 밀린 패시브의 단계가 이진 스냅샷을 오간다', () => {
  const { w, p } = quietWorld(410);
  p.up = { code_review: 1, do_not_disturb: 1, grass: 1, security_key: 1, hackathon: 1, coffee: 5, snapshot: 1 };
  tick(w, []);
  const snap = buildSnapshot(w, p.id)!;
  assert.deepEqual(decodeSnapshot(encodeSnapshot(snap)).me.up, snap.me.up);
  // 1.0.1 까지의 기록(아이템 목록)은 그대로 읽히고, 새 무기가 든 기록도 읽힌다
  assert.deepEqual(ownedUpgrades([{ id: 'rubber_duck', level: 8 }, { id: 'coffee', level: 5 }]), [{ id: 'rubber_duck', level: 8 }, { id: 'coffee', level: 5 }]);
  assert.deepEqual(upgradesOf(p.up).map((u) => u.id), ['code_review', 'do_not_disturb', 'grass', 'security_key', 'hackathon', 'coffee', 'snapshot']);
});
