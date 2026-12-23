import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chestText, parseChest } from './chest';

test('chest: 서버가 보낸 보물상자 메시지는 모양이 맞을 때만 받는다', () => {
  const two = { t: 'chest', no: 2, items: ['console_log', 'rubber_duck'], levels: [4, 8], pay: 3, heal: 0 };
  assert.deepEqual(parseChest(two), two);
  // 모르는 강화, 없거나 너무 많은 개수(빈 상자는 refill 로 온다), 이상한 번호·수당·회복량, 빠진 필드
  const one = { t: 'chest', no: 1, items: ['coffee'], levels: [1], pay: 0, heal: 30 };
  assert.deepEqual(parseChest(one), one);
  const bad: Record<string, unknown>[] = [
    { items: ['nope'] }, { items: ['__proto__'] }, { items: Array(6).fill('coffee'), levels: Array(6).fill(1) }, { items: [], levels: [] }, { items: 'coffee' }, { items: undefined },
    { no: 0 }, { no: 1.5 }, { no: '1' }, { no: undefined }, { pay: -1 }, { pay: 5 }, { pay: 0.5 }, { pay: '1' }, { pay: undefined },
    { heal: -1 }, { heal: Number.NaN }, { heal: '30' },
  ];
  for (const change of bad) assert.equal(parseChest({ ...one, ...change }), null, JSON.stringify(change));
  assert.equal(parseChest(null), null);
  assert.equal(parseChest({ ...one, t: 'snap' }), null);
  // 오른 뒤의 단계: 개수가 맞고, 1 부터 그 강화의 최대 단계까지의 정수
  for (const levels of [undefined, 'x', [4], [4, 8, 1], [0, 8], [4, 9], [4.5, 8], ['4', 8], [Number.NaN, 8]]) assert.equal(parseChest({ ...two, levels }), null, JSON.stringify(levels));
});

test('chest: 알림 문구는 오른 것을 묶어서 보여 주고, 빈 칸이 있으면 야근 수당과 찬 체력을 말한다', () => {
  // 항목 안의 띄어쓰기는 줄이 바뀌지 않는 공백이다 (아래 검사)
  const text = (items: Parameters<typeof chestText>[0], heal: number, pay = 0): string => chestText(items, pay, heal).replace(/\u00a0/g, ' ');
  assert.equal(text(['console_log', 'rubber_duck'], 0), '🎁 보물상자: console.log() +1, 러버덕 +1');
  assert.equal(text(['rubber_duck', 'coffee', 'rubber_duck'], 0), '🎁 보물상자: 러버덕 +2, 아이스 아메리카노 +1');
  assert.equal(text([], 30), '🎁 보물상자: 체력 +30');
  assert.equal(text(['coffee'], 29.6), '🎁 보물상자: 아이스 아메리카노 +1, 체력 +30');
  assert.equal(text(['coffee'], 30, 2), '🎁 보물상자: 아이스 아메리카노 +1, 야근 수당 +4%, 체력 +30');
  assert.equal(text([], 0), '🎁 보물상자: 더 올릴 것이 없어요');
  // 진화한 것은 앞에 따로 알린다
  assert.equal(text(['rubber_duck', 'debugger'], 0), '🎁 보물상자: ✨ 디버거 진화!, 러버덕 +1');
  assert.equal(text(['friday_deploy', 'monitoring', 'coffee', 'coffee', 'regex'], 0), '🎁 보물상자: ✨ 금요일 배포 진화!, ✨ 24시간 모니터링 진화!, 아이스 아메리카노 +2, 정규표현식 +1');
  assert.ok(parseChest({ t: 'chest', no: 1, items: ['debugger'], levels: [1], pay: 0, heal: 0 }), '진화한 무기도 아는 강화다');
});

test('chest: 좁은 화면에서는 쉼표 뒤에서만 줄이 바뀐다 (한 항목이 두 줄로 갈라지지 않는다)', () => {
  const t = chestText(['dual_monitor', 'two_factor'], 0, 0);
  // 줄이 바뀔 수 있는 보통 공백은 머리말 뒤와 쉼표 뒤뿐이다
  assert.deepEqual(t.split(' '), ['🎁', '보물상자:', '듀얼\u00a0모니터\u00a0+1,', '2단계\u00a0인증\u00a0+1']);
});
