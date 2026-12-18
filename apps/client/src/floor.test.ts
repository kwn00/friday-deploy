import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PAL } from './art';
import { FLOOR_PROPS, FLOOR_TILE, TILE_VARIANTS, floorTilePixels } from './floor';
import { ALL_THEMES, STAGE_FLOORS } from './themes';

const FLOORS = [...ALL_THEMES.map((t) => t.floor), ...Object.values(STAGE_FLOORS)];

test('floor: 칸 무늬는 32×32 를 빈틈없이 채우고, 같은 번호는 늘 같은 모양이다', () => {
  for (const f of FLOORS) {
    for (const dark of [false, true]) {
      for (let v = 0; v < TILE_VARIANTS; v++) {
        const p = floorTilePixels(f, dark, v);
        assert.equal(p.w, FLOOR_TILE);
        assert.equal(p.h, FLOOR_TILE);
        for (let i = 3; i < p.data.length; i += 4) assert.equal(p.data[i], 255, '투명한 칸이 있다');
        assert.deepEqual(floorTilePixels(f, dark, v).data, p.data, '다시 구우면 모양이 바뀐다');
      }
      assert.notDeepEqual(floorTilePixels(f, dark, 0).data, floorTilePixels(f, dark, 1).data, '무늬가 모두 같다');
    }
  }
});

test('floor: 바닥 무늬는 게임 속 물건보다 어둡다 (적·경험치와 헷갈리지 않게)', () => {
  for (const f of FLOORS) {
    const p = floorTilePixels(f, false, 0);
    let max = 0;
    for (let i = 0; i < p.data.length; i += 4) max = Math.max(max, p.data[i]! + p.data[i + 1]! + p.data[i + 2]!);
    assert.ok(max / 3 < 90, `가장 밝은 점이 ${Math.round(max / 3)}`);
  }
});

test('floor: 소품은 직사각형이고 팔레트에 있는 색만 쓴다, 바닥마다 소품이 있다', () => {
  for (const f of FLOORS) assert.ok(FLOOR_PROPS[f.props].length > 0, f.props);
  for (const [set, props] of Object.entries(FLOOR_PROPS)) {
    for (const rows of props) {
      const w = rows[0]!.length;
      for (const r of rows) {
        assert.equal(r.length, w, `${set}: 줄 길이가 다르다 (${r})`);
        for (const ch of r) assert.ok(ch === '.' || ch in PAL, `${set}: 팔레트에 없는 글자 ${ch}`);
      }
    }
  }
});
