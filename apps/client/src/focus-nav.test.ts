import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freshKey, offerKeyOf } from './focus-nav';

const at = (code: string, count: number, focused: number, columns: number): number | null => {
  const k = offerKeyOf(code, count, focused, columns);
  return k?.do === 'focus' ? k.at : null;
};

test('키보드로 고르기: 숫자와 숫자판은 그 카드를 바로, 없는 번호는 아무 일도 없다', () => {
  assert.deepEqual(offerKeyOf('Digit1', 3, -1, 1), { do: 'pick', at: 0 });
  assert.deepEqual(offerKeyOf('Numpad3', 3, 0, 1), { do: 'pick', at: 2 });
  for (const code of ['Digit4', 'Digit0', 'Numpad0', 'Digit9']) assert.equal(offerKeyOf(code, 3, 0, 1), null, code);
  assert.deepEqual(offerKeyOf('KeyR', 3, 1, 3), { do: 'reroll' });
  for (const code of ['Enter', 'Space', 'KeyP', 'Escape', 'KeyM', 'Tab', 'toString', '']) assert.equal(offerKeyOf(code, 3, 0, 1), null, code);
  assert.equal(offerKeyOf('KeyR', 0, -1, 1), null, '카드가 없으면 창이 아니다');
});

test('키보드로 고르기: 방향키와 WASD 로 초점이 옮겨 가고, 처음에는 첫 카드나 마지막 카드로 들어간다', () => {
  for (const code of ['ArrowDown', 'KeyS', 'ArrowRight', 'KeyD']) assert.equal(at(code, 3, -1, 1), 0, code);
  for (const code of ['ArrowUp', 'KeyW', 'ArrowLeft', 'KeyA']) assert.equal(at(code, 3, -1, 1), 2, code);
  // 한 칸씩 쌓였을 때와 한 줄일 때는 네 방향이 모두 앞뒤이고 끝에서 돈다
  for (const columns of [1, 3]) {
    assert.deepEqual(['ArrowDown', 'ArrowRight'].map((c) => at(c, 3, 2, columns)), [0, 0]);
    assert.deepEqual(['ArrowUp', 'ArrowLeft'].map((c) => at(c, 3, 0, columns)), [2, 2]);
  }
  // 2×2: 위아래는 같은 칸의 윗줄·아랫줄, 없으면 그대로
  assert.deepEqual([at('ArrowDown', 4, 0, 2), at('ArrowDown', 4, 1, 2), at('ArrowUp', 4, 3, 2), at('ArrowDown', 4, 2, 2), at('ArrowUp', 4, 1, 2), at('ArrowRight', 4, 1, 2)], [2, 3, 1, 2, 1, 2]);
  // 셋이 두 칸으로: 아래에 카드가 없으면 그대로
  assert.equal(at('ArrowDown', 3, 1, 2), 1);
});

test('키보드로 고르기: 되풀이 입력과 브라우저 단축키는 받지 않는다', () => {
  const key = { repeat: false, ctrlKey: false, metaKey: false, altKey: false };
  assert.equal(freshKey(key), true);
  for (const k of ['repeat', 'ctrlKey', 'metaKey', 'altKey'] as const) assert.equal(freshKey({ ...key, [k]: true }), false, k);
});
