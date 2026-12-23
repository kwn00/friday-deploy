import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVOLUTIONS, UPGRADES, UPGRADE_IDS, evolutionsUsing, type UpgradeId } from '@friday-deploy/shared';
import { completesPair, evolveHints, newlyReady, readyMaterials, readyText } from './evolve';

test('진화 안내: 재료 무기·짝 패시브·합치기마다 알맞은 문구, 이미 진화했거나 재료가 아니면 없다', () => {
  const one = (id: UpgradeId, up = {}): string | undefined => {
    const hints = evolveHints(id, up);
    assert.ok(hints.length <= 1, `${id}: ${hints.length}줄`);
    return hints[0];
  };
  assert.equal(one('console_log'), '✨ 진화: 최대 단계 + 🧪 테스트 커버리지 → 🐞 디버거');
  assert.equal(one('test_coverage', { console_log: 3 }), '✨ 진화: 🖨️ console.log() 최대 단계와 함께 → 🐞 디버거');
  assert.equal(one('canary'), '✨ 합치기: 🦉 야근 부엉이와 둘 다 최대 단계 → 🕐 24시간 모니터링');
  assert.equal(one('night_owl'), '✨ 합치기: 🐤 카나리아와 둘 다 최대 단계 → 🕐 24시간 모니터링');
  assert.equal(one('multicast'), '✨ 합치기: 📡 브로드캐스트와 둘 다 최대 단계 → 🌊 패킷 플러딩');
  assert.equal(one('prod_hotfix'), '✨ 진화: 💧 핫픽스 최대 단계와 함께 → 🌋 금요일 배포');
  // 0.4.0 에 더한 진화
  assert.equal(one('rollback'), '✨ 진화: 최대 단계 + 🙏 배포 기도 → ⏪ git reset --hard');
  assert.equal(one('deploy_prayer'), '✨ 진화: ↩️ 롤백 최대 단계와 함께 → ⏪ git reset --hard');
  assert.equal(one('regex'), '✨ 진화: 최대 단계 + 🚀 CDN → 🔎 grep -r');
  assert.equal(one('cdn'), '✨ 진화: 🔣 정규표현식 최대 단계와 함께 → 🔎 grep -r');
  assert.equal(one('ai_agent'), '✨ 진화: 최대 단계 + 📚 사이드 프로젝트 → 🧠 AGI');
  // 0.6.0 에 더한 진화
  assert.equal(one('ctrl_x'), '✨ 진화: 최대 단계 + 📋 Stack Overflow → 📑 복붙 코딩');
  assert.equal(one('git_fork'), '✨ 진화: 🧵 멀티스레드 최대 단계와 함께 → 💣 포크 폭탄');
  // 1.1.0 에 더한 진화
  assert.equal(one('rubber_duck'), '✨ 진화: 최대 단계 + ⏳ keep-alive → 🧐 코드 리뷰');
  assert.equal(one('firewall'), '✨ 진화: 최대 단계 + 🧘 워라밸 → 🔕 방해 금지 모드');
  assert.equal(one('commit_history'), '✨ 진화: 최대 단계 + 📚 사이드 프로젝트 → 🌱 잔디 심기');
  assert.equal(one('two_factor'), '✨ 진화: 최대 단계 + ⌨️ 기계식 키보드 → 🔑 보안 키');
  assert.equal(one('sprint'), '✨ 진화: 최대 단계 + ☕ 아이스 아메리카노 → 🌃 해커톤');
  assert.equal(one('snapshot'), undefined, '짝이 아닌 패시브');
  assert.equal(one('test_coverage', { debugger: 1 }), undefined, '이미 진화했으면 알리지 않는다');
});

test('진화 안내: 두 진화의 짝인 패시브는 두 줄, 내가 가진 무기의 것이 위에. 이룬 진화는 빠진다 (1.1.0)', () => {
  const socket = '✨ 진화: 🏓 핑퐁 최대 단계와 함께 → 🔌 웹소켓';
  const review = '✨ 진화: 🦆 러버덕 최대 단계와 함께 → 🧐 코드 리뷰';
  assert.deepEqual(evolveHints('keep_alive', {}), [socket, review], '가진 무기가 없으면 목록 순서');
  assert.deepEqual(evolveHints('keep_alive', { rubber_duck: 2 }), [review, socket], '가진 무기의 것이 먼저');
  assert.deepEqual(evolveHints('keep_alive', { rubber_duck: 2, ping_pong: 1 }), [socket, review], '둘 다 가졌으면 목록 순서');
  assert.deepEqual(evolveHints('keep_alive', { websocket: 1 }), [review], '웹소켓은 이미 이뤘다');
  assert.deepEqual(evolveHints('keep_alive', { websocket: 1, code_review: 1 }), []);
  // 레벨업 카드에는 두 줄일 때만 짧게 쓴다
  assert.deepEqual(evolveHints('keep_alive', { rubber_duck: 2 }, true), ['✨ 🦆 러버덕 → 🧐 코드 리뷰', '✨ 🏓 핑퐁 → 🔌 웹소켓']);
  assert.deepEqual(evolveHints('keep_alive', { websocket: 1 }, true), [review], '한 줄이면 원래 문구');
  assert.deepEqual(evolveHints('rubber_duck', {}, true), evolveHints('rubber_duck', {}));
  for (const [id, both] of [
    ['work_life', ['wfh', 'do_not_disturb']],
    ['side_project', ['agi', 'grass']],
    ['mech_keyboard', ['hmr', 'security_key']],
    ['coffee', ['absolute_zero', 'hackathon']],
  ] as const) {
    const hints = evolveHints(id, {});
    assert.equal(hints.length, 2, id);
    for (const [k, e] of both.entries()) assert.ok(hints[k]!.endsWith(`→ ${UPGRADES[e].icon} ${UPGRADES[e].name}`), `${id}: ${hints[k]}`);
  }
});

test('진화 안내: 짝이 있는 모든 것에 문구가 있고, 휴대폰 선택지 카드에 들어갈 만큼 짧다', () => {
  for (const id of UPGRADE_IDS) {
    const uses = evolutionsUsing(id).length;
    const long = evolveHints(id, {});
    const brief = evolveHints(id, {}, true);
    assert.deepEqual([long.length, brief.length], [uses, uses], id);
    for (const hint of long) assert.ok(hint.length <= 60, `${id} "${hint}" (${hint.length}자)`);
    // 두 줄이면 320px 화면의 카드에서도 저마다 한 줄에 들어가게 (실제 폭은 브라우저로 쟀다)
    if (uses > 1) for (const hint of brief) assert.ok(hint.length <= 28, `${id} "${hint}" (${hint.length}자)`);
  }
  // 진화한 무기 자체는 선택지에 나오지 않으므로 안내도 없다
  for (const e of EVOLUTIONS) assert.deepEqual(evolveHints(e.id, {}), [], UPGRADES[e.id].name);
});

test('진화 안내: 보물상자를 열면 바뀔 재료 무기 (칸에 표시)', () => {
  assert.deepEqual([...readyMaterials({ console_log: 8 })], [], '짝 패시브가 없다');
  assert.deepEqual([...readyMaterials({ console_log: 8, test_coverage: 1 })], ['console_log']);
  assert.deepEqual([...readyMaterials({ canary: 8, night_owl: 8, ping_pong: 8 })].sort(), ['canary', 'night_owl']);
  assert.deepEqual([...readyMaterials({ debugger: 1, test_coverage: 1 })], []);
});

test('진화 안내: 준비가 끝난 진화는 판마다 한 번만 알리고, 이름의 조사가 맞는다 (1.2.0)', () => {
  const told = new Set<UpgradeId>();
  const up = { console_log: UPGRADES.console_log.max, test_coverage: 1 };
  assert.deepEqual(newlyReady({ ...up, console_log: 3 }, told), []);
  assert.deepEqual(newlyReady(up, told), ['debugger']);
  assert.deepEqual(newlyReady(up, told), [], '두 번 알리지 않는다');
  assert.deepEqual(newlyReady({ debugger: 1, test_coverage: 1 }, new Set()), [], '이미 진화했다');
  assert.equal(readyText('debugger'), '🐞 다음 보물상자에서 디버거로 진화!');
  assert.match(readyText('monitoring'), /24시간 모니터링으로 진화!/);
  assert.match(readyText('wfh'), /재택근무로 진화!/);
  assert.match(readyText('agi'), /AGI 로 진화!/);
});

test('진화 안내: 고르면 짝이 맞는 카드만 금빛이다 (1.2.0)', () => {
  assert.equal(completesPair('test_coverage', 1, { console_log: 2 }), true, '짝을 처음 얻는다');
  assert.equal(completesPair('console_log', 1, { test_coverage: 1 }), true);
  assert.equal(completesPair('test_coverage', 1, {}), false, '가진 것이 없으면 짝이 아니다');
  assert.equal(completesPair('test_coverage', 2, { console_log: 2, test_coverage: 1 }), false, '이미 맞은 짝을 올리는 것은 아니다');
  assert.equal(completesPair('console_log', UPGRADES.console_log.max, { console_log: UPGRADES.console_log.max - 1, test_coverage: 1 }), true, '마지막 단계: 바로 진화할 수 있다');
  assert.equal(completesPair('canary', 1, { night_owl: 1 }), true, '합치기');
  assert.equal(completesPair('test_coverage', 1, { debugger: 1 }), false, '이미 진화했다');
});
