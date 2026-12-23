import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MoveKeys, sceneKey } from './move-keys';

test('이동 키: 판 중에는 방향키·WASD 를 이동으로 받고(기본 동작을 막는다), 대각선은 길이 1', () => {
  const k = new MoveKeys();
  assert.equal(k.down('ArrowDown', 'move'), true);
  assert.deepEqual(k.dir('move'), { dx: 0, dy: 1 });
  assert.equal(k.down('KeyD', 'move'), true);
  const d = k.dir('move');
  assert.ok(Math.abs(Math.hypot(d.dx, d.dy) - 1) < 1e-9 && d.dx > 0 && d.dy > 0);
  k.up('ArrowDown');
  assert.deepEqual(k.dir('move'), { dx: 1, dy: 0 });
  // 반대 방향을 함께 누르면 서로 지운다
  k.down('KeyA', 'move');
  assert.deepEqual(k.dir('move'), { dx: 0, dy: 0 });
  // 이동 키가 아니면 받지 않는다 (Esc, Space, PageDown 등은 그대로 둔다)
  for (const code of ['Escape', 'Space', 'PageDown', 'KeyP', 'KeyM', 'Enter', 'Tab']) assert.equal(k.down(code, 'move'), false, code);
});

test('이동 키: 판이 아니거나 겹친 화면이 떠 있으면 기본 동작을 막지 않고 움직이지도 않는다 (순위표·새 소식·메뉴를 방향키로 스크롤할 수 있게)', () => {
  for (const mode of ['off', 'hold'] as const) {
    const k = new MoveKeys();
    for (const code of ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD']) {
      assert.equal(k.down(code, mode), false, `${mode} ${code}`);
      assert.deepEqual(k.dir(mode), { dx: 0, dy: 0 }, `${mode} ${code}`);
      k.up(code);
    }
  }
});

test('이동 키: 누른 채 메뉴·선택창이 열리면 멈추고, 닫히면 다시 누르지 않아도 그 방향(대각선)으로 이어서 움직인다', () => {
  const k = new MoveKeys();
  k.down('ArrowUp', 'move');
  k.down('ArrowRight', 'move');
  const diag = k.dir('move');
  assert.ok(diag.dx > 0 && diag.dy < 0);
  assert.deepEqual(k.dir('hold'), { dx: 0, dy: 0 }, '떠 있는 동안에는 움직이지 않는다');
  // 누르고 있는 동안 계속 오는 keydown(자동 반복)은 마지막에 누른 키만 온다: 그것만으로는 대각선을 되살릴 수 없다
  assert.equal(k.down('ArrowRight', 'hold'), false);
  assert.deepEqual(k.dir('move'), diag);
});

test('이동 키: 겹친 화면이 떠 있는 동안 뗀 키는 남지 않고, 그동안 새로 누른 키는 닫히면 쓰인다', () => {
  const k = new MoveKeys();
  k.down('ArrowUp', 'move');
  k.down('ArrowRight', 'move');
  k.up('ArrowUp');
  assert.deepEqual(k.dir('move'), { dx: 1, dy: 0 });
  k.up('ArrowRight');
  assert.deepEqual(k.dir('move'), { dx: 0, dy: 0 });
  k.down('KeyA', 'hold');
  assert.deepEqual(k.dir('move'), { dx: -1, dy: 0 });
});

test('이동 키: 판이 아닐 때 누른 키는 기억하지 않는다 (타이틀·결과 화면의 키가 새 판에 남지 않게). 비우면 모두 잊는다', () => {
  const k = new MoveKeys();
  k.down('ArrowRight', 'off');
  assert.deepEqual(k.dir('move'), { dx: 0, dy: 0 });
  k.down('ArrowRight', 'move');
  k.down('KeyW', 'hold');
  k.clear();
  assert.deepEqual(k.dir('move'), { dx: 0, dy: 0 });
});

test('판이 끝나는 장면: 쓰러지는 순간 누르고 있던 이동 키로는 장면이 넘어가지 않고, 브라우저의 단축키는 막지 않는다', () => {
  const key = (code: string, k: string, more: Partial<Parameters<typeof sceneKey>[0]> = {}): ReturnType<typeof sceneKey> => sceneKey({ code, key: k, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...more });
  for (const [code, k] of [['Enter', 'Enter'], ['Space', ' '], ['Escape', 'Escape'], ['KeyR', 'r'], ['Digit1', '1']] as const) assert.equal(key(code, k), 'skip', code);
  for (const [code, k] of [['KeyW', 'w'], ['KeyD', 'ㅇ'], ['ArrowLeft', 'ArrowLeft']] as const) assert.equal(key(code, k), 'block', code);
  assert.equal(key('Enter', 'Enter', { repeat: true }), 'block', '누르고 있던 키의 자동 반복');
  assert.equal(key('KeyR', 'r', { ctrlKey: true }), 'pass');
  assert.equal(key('KeyR', 'r', { metaKey: true }), 'pass');
  assert.equal(key('F5', 'F5'), 'pass');
});
