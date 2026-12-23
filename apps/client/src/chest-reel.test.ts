import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHEST_OPENING_SECONDS, EVOLUTIONS, UPGRADES, UPGRADE_IDS, evolutionOf, type UpgradeId } from '@friday-deploy/shared';
import { AUTO_CLOSE, ChestPlay, PRESS_AFTER, STRIP_REEL, chestExtras, chestJoke, chestRow, chestSpoken, chestTitle, evolvePlan, reelIcon, reelIcons, stopAt, stopPitch, stripStops, type ChestCue } from './chest-reel';

const FIVE: UpgradeId[] = ['regex', 'coffee', 'regex', 'ping_pong', 'hotfix'];
const EVO: UpgradeId[] = ['debugger', 'regex', 'coffee'];
const never = (): boolean => false;

/** 60프레임으로 끝까지 돌리고, 일어난 일과 때를 적는다. press: 누르는 때들 */
function run(play: ChestPlay, press: number[] = [], until = 10_000): [string, number][] {
  const log: [string, number][] = [];
  const note = (cues: ChestCue[], t: number): void => {
    for (const c of cues) log.push(['at' in c ? `${c.do}${c.at}` : c.do, t]);
  };
  const left = [...press];
  for (let t = 0; t < until && !play.closed; t += 16) {
    note(play.frame(t), t);
    while (left.length > 0 && t >= left[0]!) {
      left.shift();
      note(play.press(t), t);
    }
  }
  return log;
}
const when = (log: [string, number][], what: string): number => log.find(([w]) => w === what)?.[1] ?? -1;

test('상자 릴: 첫 칸은 0.5초에, 그다음은 0.38초 간격으로 하나씩 멈추고, 소리는 두 반음씩 오른다', () => {
  assert.deepEqual([0, 1, 4].map(stopAt), [500, 880, 2020]);
  const log = run(new ChestPlay(FIVE, never, false));
  for (let i = 0; i < 5; i++) {
    const at = when(log, `stop${i}`);
    assert.ok(at >= stopAt(i) && at < stopAt(i) + 17, `${i}: ${at}`);
  }
  assert.equal(when(log, 'settled'), when(log, 'stop4'));
  assert.ok(Math.abs(stopPitch(1) / stopPitch(0) - 2 ** (2 / 12)) < 1e-9 && Math.abs(stopPitch(4) / stopPitch(3) - 2 ** (2 / 12)) < 1e-9);
});

test('상자 릴: 누르지 않아도 서버가 이어 가기 전에 진화 장면까지 다 보이고 닫힌다', () => {
  for (const items of [FIVE, EVO, ['debugger', 'websocket', 'regex', 'coffee', 'hotfix'] as UpgradeId[], ['debugger', 'websocket', 'friday_deploy'] as UpgradeId[]])
    for (const seen of [true, false])
      for (const calm of [true, false]) {
        const log = run(new ChestPlay(items, () => seen, calm));
        const evos = items.filter((id) => evolutionOf(id)).length;
        const name = `${items.join()} seen=${seen} calm=${calm}`;
        assert.equal(log.filter(([w]) => w === 'close').length, 1, name);
        assert.ok(when(log, 'close') < CHEST_OPENING_SECONDS * 1000, `${name}: ${when(log, 'close')}`);
        assert.equal(log.filter(([w]) => w.startsWith('stamp')).length, evos, name);
        assert.equal(log.filter(([w]) => w.startsWith('flash')).length, calm ? 0 : evos, `${name}: 동작 줄이기에는 번쩍임이 없다`);
        // 도장이 찍히자마자 닫히지 않는다
        if (evos > 0) assert.ok(when(log, 'close') - when(log, `stamp${evos - 1}`) >= 150, name);
      }
  assert.ok(AUTO_CLOSE < CHEST_OPENING_SECONDS * 1000);
});

test('상자 릴: 한 번 누르면 모두 멈추고, 한 번 더 누르면 받는다. 막 떴을 때와 막 멈췄을 때의 누르기는 받지 않는다', () => {
  const log = run(new ChestPlay(FIVE, never, false), [40, 200, 600, 700, 900]);
  // 600: 첫 칸은 이미 멈췄고 나머지가 한꺼번에. 700 은 두 번 누르기의 두 번째라 버린다
  assert.ok(when(log, 'stop1') >= 600 && when(log, 'stop1') === when(log, 'stop4'));
  assert.ok(when(log, 'close') >= 900 && when(log, 'close') < 930, String(when(log, 'close')));
  assert.equal(log.filter(([w]) => w.startsWith('stop')).length, 5, '칸마다 한 번만 멈춘다');
  assert.ok(PRESS_AFTER >= 200);
});

test('진화 장면: 0.3초 모이고 번쩍인 뒤 새 무기가 나오고 도장이 찍힌다. 이미 본 진화는 절반 길이', () => {
  const log = run(new ChestPlay(EVO, never, false), [300, 1000]);
  const from = when(log, 'evolve0');
  assert.ok(from >= 1000);
  const order = ['evolve0', 'flash0', 'show0', 'stamp0', 'close'].map((w) => when(log, w));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.ok(Math.abs(when(log, 'flash0') - from - 300) < 17 && Math.abs(when(log, 'show0') - from - 360) < 17);
  const [first, again] = [evolvePlan(false, false), evolvePlan(true, false)];
  assert.equal(first.settled, 900);
  for (const k of ['flash', 'show', 'stamp', 'settled', 'end'] as const) assert.equal(again[k], first[k] / 2, k);
  // 장면 도중에 누르면 다 된 모습으로, 한 번 더 누르면 닫는다
  const quick = run(new ChestPlay(EVO, never, false), [300, 1000, 1300, 1600]);
  assert.ok(when(quick, 'stamp0') < 1330 && when(quick, 'close') >= 1600 && when(quick, 'close') < 1630, JSON.stringify(quick));
});

test('상자 릴: 도는 동안 보이는 그림은 내가 가진 것뿐이고(진화한 무기는 없다), 이웃한 칸이 같은 그림으로 돌지 않는다', () => {
  const up = { regex: 4, coffee: 2, hotfix: 1, debugger: 1, multicast: 0 };
  const icons = reelIcons(up, ['regex', 'debugger']);
  assert.deepEqual([...icons].sort(), [UPGRADES.regex.icon, UPGRADES.coffee.icon, UPGRADES.hotfix.icon].sort());
  assert.ok(reelIcons({ regex: 1 }, ['regex']).length >= 3, '하나뿐이면 상자 그림을 섞는다');
  for (const n of [3, 4, 6, 12]) for (let t = 0; t < 600; t += 60) for (let c = 0; c < 4; c++) assert.notEqual(reelIcon(t, c, n), reelIcon(t, c + 1, n), `${n}개 ${t}ms ${c}칸`);
});

test('함께 하기의 띠: 칸이 몇 개든 1.2초 안에 모두 멈춘다', () => {
  for (const n of [1, 3, 5]) {
    const stops = stripStops(n);
    assert.equal(stops.length, n);
    assert.ok(stops.every((t, i) => t + 180 <= STRIP_REEL && (i === 0 || t > stops[i - 1]!)), stops.join());
  }
});

test('상자 문구: 개수에 맞는 제목, 오른 단계와 좋아지는 것, 진화는 재료', () => {
  assert.deepEqual([1, 2, 3, 5].map(chestTitle), ['🔧 패치 릴리즈', '🔧 패치 릴리즈', '📦 마이너 릴리즈!', '🎉 메이저 릴리즈!']);
  assert.deepEqual(chestExtras(0, 0), []);
  assert.deepEqual(chestExtras(2, 30.4), [{ name: '💼 야근 수당', step: '피해량 +4%' }, { name: '❤️ 체력', step: '+30' }]);
  for (const r of [0, 0.3, 0.999, 1]) assert.ok(chestJoke(r).length > 5);
  assert.deepEqual(chestRow('regex', 4), { name: '정규표현식', step: '3 → 4단계', text: chestRow('regex', 4).text });
  assert.ok(chestRow('regex', 4).text.length > 0);
  assert.deepEqual(chestRow('debugger', 1), { name: '디버거', step: '진화!', text: 'console.log() + 테스트 커버리지' });
  assert.equal(chestRow('monitoring', 1).text, '카나리아 + 야근 부엉이');
  for (const id of UPGRADE_IDS) for (let lv = 1; lv <= UPGRADES[id].max; lv++) assert.ok(chestRow(id, lv).text, `${id} ${lv}`);
  for (const e of EVOLUTIONS) assert.equal(chestRow(e.id, 1).step, '진화!');
  assert.equal(chestSpoken(['debugger', 'regex'], [1, 4], 0, 0), '디버거 진화!, 정규표현식 3 → 4단계');
  assert.equal(chestSpoken(['regex'], [4], 2, 30.4), '정규표현식 3 → 4단계, 야근 수당 피해량 +4%, 체력 +30');
});
