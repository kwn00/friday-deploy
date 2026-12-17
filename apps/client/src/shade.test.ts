import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENEMY_ART, PAL } from './art';
import { rowsToPixels, shadePixels, shadowPixels, type Pixels } from './shade';

const px = (p: Pixels, x: number, y: number): number[] => Array.from(p.data.slice((y * p.w + x) * 4, (y * p.w + x) * 4 + 4));
const bright = (c: number[]): number => c[0]! + c[1]! + c[2]!;

/** 테두리 안에 파란 상자, 가운데에 눈(안쪽 테두리 글자) */
const BOX = ['.kkkkk.', 'kbbbbbk', 'kbbbbbk', 'kbbkbbk', 'kbbbbbk', 'kbbbbbk', '.kkkkk.'];

test('음영: 위 가장자리는 밝게, 아래 가장자리는 어둡게, 가운데는 그대로', () => {
  const raw = rowsToPixels(BOX, PAL);
  const out = shadePixels(raw);
  const base = px(raw, 3, 2);
  assert.ok(bright(px(out, 3, 1)) > bright(base), '맨 위 줄');
  assert.ok(bright(px(out, 3, 5)) < bright(base), '맨 아래 줄');
  assert.deepEqual(px(out, 2, 2), px(raw, 2, 2), '안쪽');
});

test('음영: 바깥 테두리는 안쪽 색의 어두운 톤이 되고, 그림 안의 선(눈·입)과 투명한 곳은 그대로다', () => {
  const raw = rowsToPixels(BOX, PAL);
  const out = shadePixels(raw);
  const top = px(out, 3, 0);
  const bottom = px(out, 3, 6);
  assert.notDeepEqual(top, px(raw, 3, 0), '바깥 테두리는 바뀐다');
  assert.ok(top[2]! > top[0]!, '파란 안쪽 색이 비친다');
  assert.ok(bright(top) > bright(bottom), '빛 쪽 테두리가 그늘 쪽보다 밝다');
  assert.ok(bright(bottom) < 150, '그래도 테두리는 충분히 어둡다');
  assert.deepEqual(px(out, 3, 3), px(raw, 3, 3), '안쪽 선');
  assert.equal(px(out, 0, 0)[3], 0, '투명');
});

test('음영: 원본을 바꾸지 않고, 모든 적 그림에서 모양(투명한 곳)이 그대로다', () => {
  for (const [id, rows] of Object.entries(ENEMY_ART)) {
    const raw = rowsToPixels(rows, PAL);
    const copy = Uint8ClampedArray.from(raw.data);
    const out = shadePixels(raw);
    assert.deepEqual(raw.data, copy, `${id}: 원본`);
    for (let i = 3; i < raw.data.length; i += 4) assert.equal(out.data[i], raw.data[i], `${id}: 투명도`);
  }
});

test('그림자: 가운데가 진하고 가장자리가 옅은 타원, 바깥은 투명', () => {
  const s = shadowPixels(10, 3);
  assert.equal(px(s, 0, 0)[3], 0);
  assert.ok(px(s, 5, 1)[3]! > px(s, 0, 1)[3]! && px(s, 0, 1)[3]! > 0);
  assert.ok(px(s, 5, 1)[3]! > 0 && px(s, 5, 1)[3]! < 128, '반투명');
});
