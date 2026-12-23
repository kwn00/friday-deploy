import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TOAST_MS, TOAST_QUEUED_MS, TOAST_WAITING, Toasts } from './toasts';

/** 0 부터 until 까지 10ms 마다 보며 화면에 떴던 글을 차례로 모은다 */
function watch(t: Toasts, from: number, until: number): string[] {
  const seen: string[] = [];
  for (let now = from; now <= until; now += 10) {
    const text = t.at(now)?.text ?? '';
    if (text !== (seen.at(-1) ?? '')) seen.push(text);
  }
  return seen;
}

test('알림: 하나면 3.2초 떠 있다 사라진다. 보통 알림끼리는 새 것이 바로 덮는다', () => {
  const t = new Toasts();
  t.push('피자', 'item', {}, 0);
  assert.deepEqual(t.at(0), { text: '피자', kind: 'item', left: TOAST_MS });
  t.push('상자', 'item', {}, 500);
  assert.equal(t.at(500)?.text, '상자');
  assert.equal(t.at(500 + TOAST_MS - 1)?.text, '상자');
  assert.equal(t.at(500 + TOAST_MS), null);
});

test('알림: 꼭 봐야 하는 알림은 서로 덮지 않고 차례로 뜬다 (기다리는 것이 있으면 짧게)', () => {
  const t = new Toasts();
  // 첫 진화: 상자 알림 바로 뒤에 업적 알림이 온다
  t.push('진화!', 'item', { pinned: true }, 0);
  t.push('업적: 첫 진화', 'item', { pinned: true }, 1);
  assert.deepEqual(t.at(1), { text: '진화!', kind: 'item', left: TOAST_QUEUED_MS - 1 });
  assert.equal(t.at(TOAST_QUEUED_MS)?.text, '업적: 첫 진화');
  assert.equal(t.at(TOAST_QUEUED_MS + TOAST_MS - 1)?.text, '업적: 첫 진화', '마지막 것은 넉넉히');
  assert.equal(t.at(TOAST_QUEUED_MS + TOAST_MS), null);
});

test('알림: 이미 오래 떠 있던 알림은 다음 것이 오면 바로 넘어간다', () => {
  const t = new Toasts();
  t.push('업적 1', 'item', { pinned: true }, 0);
  t.push('업적 2', 'item', { pinned: true }, TOAST_QUEUED_MS + 500);
  assert.equal(t.at(TOAST_QUEUED_MS + 500)?.text, '업적 2');
});

test('알림: 30분 경고는 같은 순간의 업적보다 먼저 뜨고, 밀려난 업적은 그 뒤에 이어진다', () => {
  const t = new Toasts();
  t.push('업적: 첫 퇴근', 'item', { pinned: true }, 0);
  t.push('업적: 승진', 'item', { pinned: true }, 0);
  t.push('월요일 아침!', 'item', { urgent: true }, 0);
  assert.deepEqual(watch(t, 0, 10_000), ['월요일 아침!', '업적: 첫 퇴근', '업적: 승진', '']);
  // 이미 읽을 만큼 떠 있던 알림은 다시 띄우지 않는다
  const u = new Toasts();
  u.push('업적: 첫 퇴근', 'item', { pinned: true }, 0);
  u.push('월요일 아침!', 'item', { urgent: true }, 1500);
  assert.deepEqual(watch(u, 1500, 10_000), ['월요일 아침!', '']);
});

test('알림: 가벼운 알림은 꼭 봐야 하는 알림을 덮지도, 기다리지도 않는다. 보통 알림은 가장 새 것 하나만 잠깐 기다린다', () => {
  const t = new Toasts();
  t.push('업적', 'item', { pinned: true }, 0);
  t.push('자석!', 'item', { minor: true }, 100);
  assert.deepEqual(watch(t, 100, 10_000), ['업적', '']);
  const u = new Toasts();
  u.push('업적', 'item', { pinned: true }, 0);
  u.push('피자', 'item', {}, 100);
  u.push('상자', 'item', {}, 200);
  assert.deepEqual(watch(u, 200, 10_000), ['업적', '상자', '']);
  // 꼭 봐야 하는 것이 둘이면 보통 알림은 늦어져서 버린다. 나중에 온 업적도 보통 알림보다 먼저다
  const v = new Toasts();
  v.push('업적 1', 'item', { pinned: true }, 0);
  v.push('피자', 'item', {}, 100);
  v.push('업적 2', 'item', { pinned: true }, 200);
  assert.deepEqual(watch(v, 200, 10_000), ['업적 1', '업적 2', '']);
  // 보통 알림이 떠 있을 때는 무엇이 와도 바로 덮는다
  const w = new Toasts();
  w.push('피자', 'item', {}, 0);
  w.push('자석!', 'item', { minor: true }, 100);
  assert.equal(w.at(100)?.text, '자석!');
  w.push('업적', 'item', { pinned: true }, 200);
  assert.equal(w.at(200)?.text, '업적');
});

test('알림: 같은 동료의 새 연결 소식은 옛 소식을 대신하고, 다른 동료의 소식은 줄을 선다', () => {
  const t = new Toasts();
  t.push('kim 끊김', 'peer', { key: 'p2' }, 0);
  t.push('lee 끊김', 'peer', { key: 'p3' }, 100);
  t.push('kim 돌아옴', 'peer', { key: 'p2' }, 200);
  assert.equal(t.at(200)?.text, 'kim 돌아옴', '떠 있던 옛 소식을 바로 바꾼다');
  t.push('lee 돌아옴', 'peer', { key: 'p3' }, 300);
  assert.deepEqual(watch(t, 300, 10_000), ['kim 돌아옴', 'lee 돌아옴', ''], '기다리던 옛 소식은 버린다');
});

test('알림: 쓰러지면 아이템·업적 소식을 치우고 동료의 소식만 남긴다. 판이 끝나면 모두 비운다', () => {
  const t = new Toasts();
  t.push('업적 1', 'item', { pinned: true }, 0);
  t.push('업적 2', 'item', { pinned: true }, 0);
  t.push('kim 끊김', 'peer', { key: 'p2' }, 0);
  assert.equal(t.dropItems(100), true);
  assert.deepEqual(watch(t, 100, 10_000), ['kim 끊김', '']);
  assert.equal(t.dropItems(10_100), false, '치울 것이 없다');
  t.push('업적 3', 'item', { pinned: true }, 11_000);
  t.push('업적 4', 'item', { pinned: true }, 11_000);
  t.clear();
  assert.deepEqual(watch(t, 11_000, 20_000), []);
});

test('알림: 줄이 넘치면 보통 알림을 먼저 버린다 (어느 쪽이 먼저 와도 업적은 빠지지 않는다)', () => {
  const all = Array.from({ length: TOAST_WAITING + 1 }, (_, i) => `업적 ${i}`);
  const before = new Toasts();
  for (const text of all) before.push(text, 'item', { pinned: true }, 0);
  before.push('피자가 떨어졌어요', 'item', {}, 100);
  assert.deepEqual(watch(before, 100, 60_000), [...all, '']);
  const between = new Toasts();
  for (const text of all.slice(0, -1)) between.push(text, 'item', { pinned: true }, 0);
  between.push('피자가 떨어졌어요', 'item', {}, 50);
  between.push(all.at(-1)!, 'item', { pinned: true }, 100);
  assert.deepEqual(watch(between, 100, 60_000), [...all, '']);
});

test('알림: 한꺼번에 많이 와도 줄은 길어지지 않고, 한참 멈췄다 돌아오면(다른 탭) 늦은 소식은 버린다', () => {
  const t = new Toasts();
  for (let i = 0; i <= 9; i++) t.push(`업적 ${i}`, 'item', { pinned: true }, 0);
  const seen = watch(t, 0, 60_000);
  assert.deepEqual(seen, ['업적 0', ...Array.from({ length: TOAST_WAITING }, (_, i) => `업적 ${10 - TOAST_WAITING + i}`), '']);
  const end = TOAST_WAITING * TOAST_QUEUED_MS + TOAST_MS;
  assert.ok(end <= 12_000, `모두 보는 데 ${end}ms`);
  const u = new Toasts();
  u.push('업적 1', 'item', { pinned: true }, 0);
  u.push('업적 2', 'item', { pinned: true }, 0);
  assert.equal(u.at(60_000), null);
});

test('알림: 상자 창이 가리는 동안은 시계가 서고, 창이 닫히면 처음부터 다 보여 준다. 그사이에 온 알림도 차례를 지킨다 (1.2.0)', () => {
  const t = new Toasts();
  t.push('다음 상자에서 진화', 'item', { pinned: true, key: 'ready:debugger' }, 0);
  t.hold(true, 500);
  t.hold(true, 900); // 거듭 불러도 처음 가린 때부터
  t.drop('ready:debugger', 500);
  assert.equal(t.at(600), null, '상자를 열었으니 지난 말이다');
  t.push('첫 진화', 'item', { pinned: true }, 2000);
  t.push('야근 전사', 'item', { pinned: true }, 2500);
  t.push('피자', 'item', {}, 2600);
  assert.equal(t.at(9000)!.text, '첫 진화', '창 뒤에서 지나가지 않는다');
  t.hold(false, 20_000);
  assert.deepEqual(t.at(20_000), { text: '첫 진화', kind: 'item', left: TOAST_QUEUED_MS });
  assert.equal(t.at(20_000 + TOAST_QUEUED_MS)!.text, '야근 전사', '오래 가려져 있었어도 늦은 소식으로 버리지 않는다');
  assert.equal(t.at(20_000 + 2 * TOAST_QUEUED_MS + 100)?.text, undefined, '보통 알림은 3초 넘게 기다렸으니 버린다');
  t.hold(false, 30_000);
  t.push('다음', 'item', {}, 30_000);
  assert.equal(t.at(30_000)!.left, TOAST_MS, '걷힌 뒤에는 보통대로');
});

test('알림: 가려지기 전에 떠 있던 알림은 남은 시간만큼만 더 보인다', () => {
  const t = new Toasts();
  t.push('보물상자가 떨어졌어요', 'item', {}, 0);
  t.hold(true, 1000);
  t.hold(false, 5000);
  assert.equal(t.at(5000)!.left, TOAST_MS - 1000);
  assert.equal(t.at(4000 + TOAST_MS), null);
  // 거의 다 본 알림은 창이 닫힌 뒤에 깜빡이지 않는다
  t.push('자석', 'item', {}, 9000);
  t.hold(true, 9000 + TOAST_MS - 100);
  t.hold(false, 20_000);
  assert.equal(t.at(20_000), null);
  t.push('동료', 'peer', { key: 'peer1' }, 20_000);
  t.push('다른 것', 'item', { pinned: true, key: 'ready:a' }, 20_000);
  t.drop('ready:b', 20_000);
  t.drop('peer1', 20_000);
  assert.equal(t.at(20_000)!.text, '다른 것', '치운 자리는 바로 다음 것이 받는다');
});
