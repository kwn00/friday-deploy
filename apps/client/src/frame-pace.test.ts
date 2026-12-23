import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FramePace } from './frame-pace';

const run = (p: FramePace, ms: number, seconds: number): void => {
  for (let t = 0; t < seconds * 1000; t += ms) p.step(ms);
};

test('느린 화면: 30프레임보다 느린 채로 5초가 이어져야 줄인다', () => {
  const p = new FramePace();
  run(p, 50, 4);
  assert.equal(p.slow, false);
  run(p, 50, 3);
  assert.equal(p.slow, true);
  run(p, 16, 60);
  assert.equal(p.slow, true, '그 판에서는 그대로 (줄였다 늘렸다 하지 않는다)');
  p.reset();
  assert.equal(p.slow, false);
});

test('느린 화면: 60프레임, 절전 모드의 30프레임, 가끔 튀는 것, 화면을 떠났다 온 것은 느린 것이 아니다', () => {
  for (const ms of [16.7, 33.4]) {
    const p = new FramePace();
    run(p, ms, 30);
    assert.equal(p.slow, false, String(ms));
  }
  const p = new FramePace();
  for (let i = 0; i < 60; i++) {
    run(p, 50, 2);
    run(p, 16, 2);
  }
  assert.equal(p.slow, false, '2초씩만 느리다');
  for (let i = 0; i < 100; i++) p.step(1000);
  assert.equal(p.slow, false);
});
