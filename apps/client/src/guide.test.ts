import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DANGER_TEXT, DangerTip, GUIDE_MOVE_KEYS, GUIDE_STEPS, GUIDE_TEXT, Guide, type GuideView } from './guide';

const frame = (g: Guide, seconds: number, v: Partial<GuideView> = {}): boolean => {
  let ended = false;
  for (let t = 0; t < seconds; t += 0.1) ended = g.update({ dt: 0.1, moving: false, level: 1, xp: 0, ...v }) || ended;
  return ended;
};

test('첫 판 안내: 움직이기 → 목표 → 경험치 → 레벨업 → 체력 차례로, 해 본 만큼 넘어가고 끝나면 한 번만 알린다', () => {
  const g = new Guide();
  assert.equal(g.step, 'move');
  assert.equal(g.text, GUIDE_TEXT.move);
  // 움직여도 3초는 읽을 틈을 준다
  frame(g, 2, { moving: true });
  assert.equal(g.step, 'move');
  frame(g, 1.2, { moving: true });
  // 목표는 할 일이 없는 줄이다: 읽을 틈(3초)만 주고 넘어간다
  assert.equal(g.step, 'goal');
  assert.match(GUIDE_TEXT.goal, /30분을 버티면 퇴근/);
  frame(g, 2.4);
  assert.equal(g.step, 'goal');
  frame(g, 0.8);
  assert.equal(g.step, 'gems');
  // 경험치를 주우면 다음 줄
  frame(g, 3.2, { xp: 1 });
  assert.equal(g.step, 'levelup');
  frame(g, 3.2, { level: 2 });
  assert.equal(g.step, 'heal');
  assert.match(GUIDE_TEXT.heal, /닿으면 체력이 깎여요.*피자/);
  assert.equal(frame(g, 7), true, '끝나는 순간을 알린다 (다 봤다고 기억할 때)');
  assert.equal(g.done, true);
  assert.equal(g.text, null);
  assert.equal(frame(g, 5), false, '끝난 뒤에는 다시 알리지 않는다');
});

test('첫 판 안내: 아무것도 하지 않아도 한 줄은 10초까지만 보여 주고, 멈춰 있는 동안(dt 0)은 흐르지 않는다', () => {
  const g = new Guide();
  frame(g, 30, { dt: 0 });
  assert.equal(g.step, 'move', '선택창·메뉴로 멈춰 있으면 그대로');
  for (const step of GUIDE_STEPS) {
    assert.equal(g.step, step);
    frame(g, step === 'goal' ? 3.2 : 10.2);
  }
  assert.equal(g.done, true);
});

test('첫 판 안내: 차례가 왔을 때 이미 레벨업해 봤으면 그 줄은 건너뛴다. 보는 도중에 레벨업하면 읽을 틈을 준다 (1.2.0)', () => {
  const g = new Guide();
  const seen: (string | null)[] = [];
  for (let t = 0; t < 30; t += 0.1) {
    if (seen.at(-1) !== g.step) seen.push(g.step);
    g.update({ dt: 0.1, moving: true, level: t > 2.5 ? 2 : 1, xp: 1 });
  }
  assert.deepEqual(seen, ['move', 'goal', 'gems', 'heal', null]);
  const late = new Guide();
  frame(late, 9.5, { moving: true, xp: 1 });
  assert.equal(late.step, 'levelup');
  frame(late, 1, { level: 2 });
  assert.equal(late.step, 'levelup');
  frame(late, 2.5, { level: 2 });
  assert.equal(late.step, 'heal');
});

test('첫 판 안내: 움직이는 법은 기기에 맞게 하나만 말한다 (휴대폰에 WASD 를, 데스크톱에 끌기를 말하지 않는다)', () => {
  assert.equal(new Guide(false, true).text, GUIDE_MOVE_KEYS);
  assert.match(GUIDE_MOVE_KEYS, /WASD/);
  assert.doesNotMatch(GUIDE_TEXT.move, /WASD|방향키/);
  const g = new Guide(false, true);
  frame(g, 3.2, { moving: true });
  assert.equal(g.text, GUIDE_TEXT.goal, '나머지 줄은 같다');
  assert.equal(new Guide(true, true).text, null);
});

test('첫 판 안내: 이미 다 봤으면 처음부터 끝나 있고, 이상한 dt 는 무시한다', () => {
  assert.equal(new Guide(true).text, null);
  const g = new Guide();
  for (const dt of [Number.NaN, -1, Number.POSITIVE_INFINITY]) g.update({ dt, moving: true, level: 9, xp: 9 });
  assert.equal(g.step, 'move');
  // 한 프레임이 아주 길어도(탭을 다녀왔다) 0.5초로 친다
  g.update({ dt: 100, moving: true, level: 1, xp: 0 });
  assert.equal(g.step, 'move');
});

test('붉은 자리 안내: 처음 보인 순간 바로 한 번, 5초쯤 보이고 다시 뜨지 않는다. 멈춰 있는 동안에는 뜨지도 흐르지도 않는다 (1.2.0)', () => {
  const t = new DangerTip(false);
  assert.equal(t.update(0.1, false), false);
  assert.equal(t.update(0, true), false, '창이 떠 있는 동안에는 시작하지 않는다');
  assert.equal(t.text, null);
  assert.equal(t.update(0.1, true), true, '이때 봤다고 기억한다');
  assert.equal(t.text, DANGER_TEXT);
  for (let i = 0; i < 100; i++) t.update(0, true);
  assert.equal(t.text, DANGER_TEXT, '멈춰 있으면 그대로');
  for (let i = 0; i < 49; i++) assert.equal(t.update(0.1, true), false);
  assert.equal(t.text, DANGER_TEXT);
  for (let i = 0; i < 3; i++) t.update(0.1, false);
  assert.equal(t.text, null);
  assert.equal(t.update(0.1, true), false, '한 번뿐');
  const seen = new DangerTip(true);
  seen.update(0.1, true);
  assert.equal(seen.text, null);
});
