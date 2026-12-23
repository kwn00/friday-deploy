import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ADR_IDS, CHARACTER_IDS, DEFAULT_CHARACTER, DEFAULT_STAGE, EVOLUTIONS, PASSIVE_IDS, STAGE_IDS, WEAPON_IDS, WEAPON_SLOTS, isBaseWeapon, type CharacterId } from '@friday-deploy/shared';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_IDS,
  BASEMENT_ONLY,
  achievementEntries,
  achievementProgress,
  achievementSummary,
  achievementText,
  charLocked,
  charUnlockedBy,
  emptyProgress,
  grandfather,
  mergeProgress,
  nextGoal,
  parseProgress,
  recordRun,
  serializeProgress,
  stageLockedBy,
  stageUnlockedBy,
  type Progress,
  type RunFacts,
} from './achievements';
import { codexProgress, emptyCodex, parseCodex, recordAdrs, type Codex } from './codex';

const MIN = 60;
const run = (f: Partial<RunFacts> = {}): RunFacts => ({
  stage: DEFAULT_STAGE,
  coop: false,
  char: DEFAULT_CHARACTER,
  time: 0,
  kills: 0,
  level: 1,
  up: {},
  overtimePay: 0,
  ended: false,
  watched: false,
  ...f,
});

test('업적: 처음에는 기본 캐릭터·첫 스테이지만 열려 있고, 나머지는 업적 하나로 열린다', () => {
  const p = emptyProgress();
  for (const c of CHARACTER_IDS) {
    if (c === DEFAULT_CHARACTER) {
      assert.equal(charUnlockedBy(c), undefined);
      assert.equal(charLocked(p, c), false);
    } else {
      assert.ok(charUnlockedBy(c), c);
      assert.equal(charLocked(p, c), true, c);
    }
  }
  for (const s of STAGE_IDS) {
    if (s === DEFAULT_STAGE) assert.equal(stageLockedBy(p, s), false);
    else assert.equal(stageLockedBy(p, s), true, s);
  }
  // 하나의 업적은 하나만 연다
  const opens = ACHIEVEMENT_IDS.filter((id) => (ACHIEVEMENTS[id] as { unlocks?: unknown }).unlocks);
  assert.equal(opens.length, CHARACTER_IDS.length - 1 + STAGE_IDS.length - 1);
});

test('업적: 판의 사실로 이루고, 이미 이룬 것은 다시 돌려주지 않는다. 열린 것이 풀린다', () => {
  const p = emptyProgress();
  const codex = emptyCodex();
  assert.deepEqual(recordRun(p, run({ time: 14 * MIN }), codex), []);
  assert.deepEqual(recordRun(p, run({ time: 15 * MIN }), codex), ['office_15']);
  assert.equal(stageLockedBy(p, 'basement'), false, '사무실 15분으로 지하실이 열린다');
  assert.deepEqual(recordRun(p, run({ time: 16 * MIN }), codex), [], '두 번 주지 않는다');
  assert.deepEqual(recordRun(p, run({ stage: 'basement', time: 30 * MIN, kills: 2000, ended: true }), codex).sort(), ['basement_10', 'basement_30', 'first_run', 'kills_2000', 'kills_500'].sort());
  assert.equal(charLocked(p, 'startup'), false);
  assert.equal(charLocked(p, 'senior'), true, '지하실 30분으로는 시니어가 열리지 않는다 (사무실 30분)');
  assert.deepEqual(recordRun(p, run({ time: 30 * MIN }), codex), ['office_30']);
  assert.equal(charLocked(p, 'senior'), false);
  const evo = EVOLUTIONS[0]!.id;
  assert.deepEqual(recordRun(p, run({ up: { [evo]: 1 } }), codex), ['first_evo']);
  assert.equal(charLocked(p, 'devops'), false);
});

test('업적: 관전만 한 판은 세지 않는다. 판을 끝낸 캐릭터를 모으면 올스타', () => {
  const p = emptyProgress();
  const codex = emptyCodex();
  assert.deepEqual(recordRun(p, run({ time: 30 * MIN, kills: 9000, ended: true, watched: true }), codex), []);
  assert.equal(p.c.size, 0);
  for (const [i, c] of CHARACTER_IDS.entries()) {
    const fresh = recordRun(p, run({ char: c, ended: true }), codex);
    assert.equal(fresh.includes('all_chars'), i === CHARACTER_IDS.length - 1, c);
  }
  // 판이 끝나기 전에는 캐릭터를 적지 않는다
  const q = emptyProgress();
  recordRun(q, run({ char: 'senior' }), codex);
  assert.equal(q.c.size, 0);
});

test('업적: 함께 하기·무기 칸·레벨·야근 수당', () => {
  const p = emptyProgress();
  const codex = emptyCodex();
  assert.deepEqual(recordRun(p, run({ coop: true, time: 10 * MIN }), codex), ['pair_10']);
  const weapons = WEAPON_IDS.filter((w) => isBaseWeapon(w));
  assert.deepEqual(recordRun(p, run({ up: Object.fromEntries(weapons.slice(0, WEAPON_SLOTS - 1).map((w) => [w, 1])) }), codex), []);
  assert.deepEqual(recordRun(p, run({ up: Object.fromEntries(weapons.slice(0, WEAPON_SLOTS).map((w) => [w, 1])) }), codex), ['full_slots']);
  assert.deepEqual(recordRun(p, run({ level: 30 }), codex), ['level_30']);
  assert.deepEqual(recordRun(p, run({ overtimePay: 1 }), codex), ['overtime']);
});

test('업적: 저장 형식은 되읽을 수 있고, 망가졌거나 모르는 값은 버린다', () => {
  const p = emptyProgress();
  p.a.add('office_30').add('first_run');
  p.c.add('senior');
  p.b = true;
  const raw = serializeProgress(p);
  assert.deepEqual(JSON.parse(raw), { v: 1, a: ['first_run', 'office_30'], c: ['senior'], b: 1 });
  const back = parseProgress(raw);
  assert.deepEqual([[...back.a], [...back.c], back.b], [['first_run', 'office_30'], ['senior'], true]);
  for (const bad of [null, '', '{', '[]', '"x"', '{"v":2,"a":["first_run"]}', 'null']) {
    const q = parseProgress(bad);
    assert.deepEqual([q.a.size, q.c.size, q.b], [0, 0, false], String(bad));
  }
  const odd = parseProgress('{"v":1,"a":["first_run","nope","__proto__",3],"c":["hacker","devops"],"b":true}');
  assert.deepEqual([[...odd.a], [...odd.c], odd.b], [['first_run'], ['devops'], false], 'b 는 1 만');
});

test('업적: 다른 탭이 저장한 것과 합치면 어느 쪽도 잃지 않는다 (업적, 캐릭터, 지하실 표시)', () => {
  // 탭 1 은 먼저 열려 있었고, 그사이 탭 2 가 15분을 버텨 저장했다
  const tab1 = parseProgress('{"v":1,"a":["first_run"],"c":["junior"]}');
  const stored = '{"v":1,"a":["first_run","office_15"],"c":["senior"],"b":1}';
  assert.equal(stageLockedBy(tab1, 'basement'), true);
  recordRun(tab1, run({ kills: 500, ended: true }), emptyCodex());
  assert.equal(mergeProgress(tab1, parseProgress(stored)), true);
  assert.deepEqual(JSON.parse(serializeProgress(tab1)), { v: 1, a: ['first_run', 'office_15', 'kills_500'], c: ['junior', 'senior'], b: 1 });
  assert.equal(stageLockedBy(tab1, 'basement'), false, '다른 탭에서 연 지하실이 열려 있다');
  assert.equal(mergeProgress(tab1, parseProgress(stored)), false, '더할 것이 없으면 false');
  // 지하실 표시만 더해져도 알린다. 이미 있는 표시는 지우지 않는다
  const only = emptyProgress();
  assert.equal(mergeProgress(only, parseProgress('{"v":1,"a":[],"c":[],"b":1}')), true);
  assert.equal(mergeProgress(only, emptyProgress()), false);
  assert.equal(only.b, true);
  // 저장이 막혔거나(null) 망가졌거나 모르는 형식이면 이 탭의 것을 그대로 둔다
  const before = serializeProgress(tab1);
  for (const bad of [null, '', '{', '[]', 'null', '{"v":2,"a":["kills_5000"]}', '{"v":1,"a":["nope"],"c":3}']) {
    assert.equal(mergeProgress(tab1, parseProgress(bad)), false, String(bad));
    assert.equal(serializeProgress(tab1), before, String(bad));
  }
});

test('업적: 여러 탭에서 한 명씩 끝낸 캐릭터도 합치면 올스타', () => {
  const p = emptyProgress();
  p.c.add(CHARACTER_IDS[0]);
  mergeProgress(p, { a: new Set(), c: new Set(CHARACTER_IDS.slice(2)), b: false });
  assert.ok(recordRun(p, run({ char: CHARACTER_IDS[1], ended: true }), emptyCodex()).includes('all_chars'));
});

test('업적: 결과 화면에는 무엇이 열렸는지 한 줄씩, 나머지는 한 줄에 모아 적는다', () => {
  const name = (u: { char?: CharacterId; stage?: string }): string => (u.char ? '🧓 시니어 개발자' : '🕯️ 레거시 지하실');
  /** 줄이 바뀌지 않게 넣은 빈칸(nbsp)을 보통 빈칸으로 */
  const summary = (...ids: Parameters<typeof achievementSummary>[0]): { unlocks: string[]; others: string } => {
    const s = achievementSummary(ids, name);
    return { unlocks: s.unlocks.map((x) => x.replace(/\u00a0/g, ' ')), others: s.others.replace(/\u00a0/g, ' ') };
  };
  assert.deepEqual(summary(), { unlocks: [], others: '' });
  assert.deepEqual(summary('office_30'), { unlocks: ['🧓 시니어 개발자가 열렸어요 · 첫 퇴근'], others: '' });
  assert.deepEqual(summary('first_run', 'office_15', 'level_30', 'office_30'), {
    unlocks: ['🕯️ 레거시 지하실이 열렸어요 · 반차 생존', '🧓 시니어 개발자가 열렸어요 · 첫 퇴근'],
    others: '🏁 첫 출근, 📈 승진 대상자',
  });
  // 열린 것이 없는 업적이 셋부터는 몇 개인지만: 처음 이긴 판은 열 개가 넘어 회고를 밀어낸다
  assert.equal(summary('office_30', 'first_run', 'level_30', 'kills_500').others, '그 밖의 업적 3개');
  // 열린 것이 하나도 없는 판(첫 판이 대개 그렇다)은 넷까지 이름을 적는다: '새 업적 3개' 아래에 '업적 3개' 만 있으면 무엇인지 모른다
  assert.equal(summary('first_run', 'level_30', 'kills_500').others.split(', ').length, 3);
  assert.equal(summary('first_run', 'level_30', 'kills_500', 'ticket_5', 'adr_all').others, '업적 5개');
  // 좁은 화면에서 줄이 바뀔 수 있는 곳은 · 와 쉼표 뒤뿐
  assert.equal(achievementSummary(['office_30'], name).unlocks[0]!.split(' ').length, 3);
  assert.equal(achievementSummary(['first_run', 'level_30'], name).others.split(' ').length, 2);
});

test('업적: 0.9.0 전에 지하실을 해 본 브라우저는 지하실이 열려 있다', () => {
  assert.ok(BASEMENT_ONLY.size > 0);
  const p = emptyProgress();
  assert.equal(grandfather(p, emptyCodex(), null), false);
  assert.equal(stageLockedBy(p, 'basement'), true);
  // 지하실을 골라 둔 채였다
  const a = emptyProgress();
  assert.equal(grandfather(a, emptyCodex(), 'basement'), true);
  assert.equal(stageLockedBy(a, 'basement'), false);
  assert.equal(grandfather(a, emptyCodex(), 'basement'), false, '한 번만');
  // 도감에 지하실에만 나오는 버그가 있다
  const b = emptyProgress();
  const codex = emptyCodex();
  codex.e.add([...BASEMENT_ONLY][0]!);
  assert.equal(grandfather(b, codex, 'office'), true);
  assert.equal(stageLockedBy(b, 'basement'), false);
  // 캐릭터는 그대로 잠겨 있다
  for (const c of CHARACTER_IDS) if (c !== DEFAULT_CHARACTER) assert.equal(charLocked(b, c), true, c);
});

test('업적: 알림 문구와 화면 목록', () => {
  assert.equal(achievementText('first_run'), '🎖️ 업적: 🏁 첫 출근');
  assert.equal(achievementText('office_30', '🧓 시니어 개발자'), '🎖️ 업적: 🌙 첫 퇴근 · 🧓 시니어 개발자가 열렸어요');
  assert.equal(achievementText('office_15', '🕯️ 레거시 지하실'), '🎖️ 업적: 🕒 반차 생존 · 🕯️ 레거시 지하실이 열렸어요');
  const p = emptyProgress();
  p.a.add('office_30');
  const name = (u: { char?: CharacterId; stage?: string }): string => u.char ?? u.stage ?? '';
  const list = achievementEntries(p, name);
  assert.deepEqual(list.map((x) => x.id), ACHIEVEMENT_IDS);
  const senior = list.find((x) => x.id === 'office_30')!;
  assert.deepEqual([senior.done, senior.reward], [true, 'senior 열림']);
  assert.equal(list.find((x) => x.id === 'first_run')!.reward, '');
  assert.deepEqual(achievementProgress(p), { done: 1, total: ACHIEVEMENT_IDS.length });
  assert.equal(stageUnlockedBy('basement'), 'office_15');
  for (const x of list) assert.ok(x.icon && x.name && x.desc && !/[<>&]/.test(x.name + x.desc), x.id);
});

test('업적(1.2.0): 무중단 배포, 의사 결정자, 온콜 담당, 코드 리뷰어의 손길', () => {
  const p = emptyProgress();
  const codex = emptyCodex();
  assert.deepEqual(recordRun(p, run({ won: false, tickets: 4, raises: 0, adr: ['gc'] }), codex), []);
  assert.deepEqual(recordRun(p, run({ coop: true, raises: 1 }), codex), ['raise_1']);
  assert.deepEqual(recordRun(p, run({ tickets: 5 }), codex), ['ticket_5']);
  assert.ok(recordRun(p, run({ time: 30 * MIN, ended: true, won: true }), codex).includes('outage_down'));
  // 결정은 여러 판에 걸쳐 도감에 모인 것으로 센다
  recordAdrs(codex, ADR_IDS.slice(1));
  assert.deepEqual(recordRun(p, run(), codex), []);
  recordAdrs(codex, ['micro']);
  assert.deepEqual(recordRun(p, run(), codex), ['adr_all']);
  // 관전만 한 판으로는 이루지 못한다
  assert.deepEqual(recordRun(emptyProgress(), run({ won: true, tickets: 9, raises: 3, watched: true }), codex), []);
});

test('다음 목표: 남은 것이 30% 안인 것 가운데 가장 가까운 업적 한 줄. 이룬 것과 이 판으로 이룰 수 없는 것은 고르지 않는다', () => {
  const p = emptyProgress();
  const text = (f: Partial<RunFacts>, q = p): string | undefined => nextGoal(q, run(f))?.text;
  assert.equal(text({ time: 100 }), undefined);
  assert.equal(text({ time: 15 * MIN - 144 }), '레거시 지하실까지 2분 24초!');
  assert.equal(text({ time: 15 * MIN * 0.7 }), '레거시 지하실까지 4분 30초!', '꼭 30% 남은 것까지');
  assert.equal(text({ time: 15 * MIN * 0.69 }), undefined);
  assert.equal(text({ time: 14 * MIN }), '레거시 지하실까지 1분!');
  assert.equal(text({ time: 14.99 * MIN }), '레거시 지하실까지 1초!');
  assert.deepEqual(nextGoal(p, run({ kills: 460, time: 15 * MIN - 144 })), { id: 'kills_500', text: '버그 사냥꾼까지 버그 40마리!', far: 0.08 }, '더 가까운 쪽');
  assert.equal(text({ kills: 1500 }), '스타트업 개발자까지 버그 500마리!');
  assert.equal(text({ kills: 3999 }), '버그 박멸까지 버그 1,001마리!');
  assert.equal(text({ level: 27 }), '승진 대상자까지 3레벨!');
  assert.equal(text({ tickets: 4 }), '온콜 담당까지 티켓 1번!');
  assert.equal(text({ up: { console_log: 1, regex: 1, hotfix: 1, canary: 1, sprint: 2 } }), '풀스택까지 무기 1개!');
  // 다른 스테이지, 혼자 한 판
  assert.equal(text({ stage: 'basement', time: 9 * MIN }), '지하실 적응까지 1분!');
  assert.equal(text({ coop: true, time: 9 * MIN }), '페어 프로그래밍까지 1분!');
  assert.equal(text({ time: 9 * MIN }), undefined);
  // 이룬 것은 빼고, 다 이룬 판과 관전에는 없다
  const q = emptyProgress();
  q.a.add('office_15');
  assert.equal(text({ time: 14 * MIN }, q), undefined);
  assert.equal(text({ time: 29 * MIN }, q), '시니어 개발자까지 1분!');
  for (const id of ACHIEVEMENT_IDS) q.a.add(id);
  assert.equal(nextGoal(q, run({ time: 14 * MIN, kills: 499, level: 29 })), null);
  assert.equal(nextGoal(p, run({ time: 14 * MIN, watched: true })), null);
  // progress 와 check 가 같은 자리를 본다: 목표에 닿으면 이룬 것이고, 하나 모자라면 아니다
  for (const id of ACHIEVEMENT_IDS) {
    const def = ACHIEVEMENTS[id] as { progress?: (f: RunFacts) => [number, number]; check: (f: RunFacts, ctx: { codex: Codex; progress: Progress }) => boolean; unit?: unknown };
    assert.equal(def.progress === undefined, def.unit === undefined, id);
    if (!def.progress) continue;
    const goal = def.progress(run())[1];
    const weapons = Object.fromEntries(WEAPON_IDS.map((w, i) => [w, i]));
    for (const n of [goal - 1, goal]) {
      const up = Object.fromEntries(Object.keys(weapons).slice(0, Math.min(n, WEAPON_IDS.length)).map((w) => [w, 1]));
      const f = run({ stage: id.startsWith('basement') ? 'basement' : 'office', coop: true, time: n, kills: n, level: n, tickets: n, up });
      assert.equal(def.check(f, { codex: emptyCodex(), progress: emptyProgress() }), def.progress(f)[0] >= goal, `${id} ${n}`);
      assert.equal(def.progress(f)[0], n, id);
    }
  }
});

test('업적: 도감 항목이 늘어도(1.1.0 의 진화 다섯) 이미 이룬 "도감 절반"·"진화 다섯 가지"는 그대로이고, 저장된 도감도 그대로 읽힌다', () => {
  // 1.0.1 의 도감(항목 80개)에서 딱 절반을 채운 브라우저: 무기 23 + 진화 5 + 패시브 12
  const added = new Set(['code_review', 'do_not_disturb', 'grass', 'security_key', 'hackathon']);
  const olds = EVOLUTIONS.map((e) => e.id).filter((id) => !added.has(id));
  const u = [...WEAPON_IDS.filter(isBaseWeapon), ...olds.slice(0, 5), ...PASSIVE_IDS.slice(0, 12)];
  const codex = parseCodex(JSON.stringify({ v: 1, u, e: [] }));
  assert.equal(codex.u.size, 40, '저장된 것을 하나도 잃지 않는다');
  assert.ok(codexProgress(codex).found * 2 < codexProgress(codex).total, '새 기준으로는 절반이 안 된다');
  const p = parseProgress(JSON.stringify({ v: 1, a: ['first_run', 'evo_5', 'codex_half'], c: ['junior'] }));
  recordRun(p, run({ time: 60, ended: true }), codex);
  assert.ok(p.a.has('codex_half') && p.a.has('evo_5'), '이룬 업적은 다시 따지지 않는다');
  assert.deepEqual([...parseProgress(serializeProgress(p)).a], ['first_run', 'evo_5', 'codex_half']);
  // 새 진화도 "진화 다섯 가지"에 센다
  const fresh = emptyProgress();
  assert.ok(recordRun(fresh, run(), parseCodex(JSON.stringify({ v: 1, u: [...added], e: [] }))).includes('evo_5'));
});
