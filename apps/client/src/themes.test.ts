import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CHARACTER_IDS, GAME_TAGLINE, THEME_IDS, THEME_SCHEDULE, isThemeId, themeAt } from '@friday-deploy/shared';
import { CHARACTER_ART, DEV_W, PAL } from './art';
import { ALL_THEMES, THEMES, devFrames, type UiToken } from './themes';

const COLOR = /^#[0-9a-f]{6}$/i;
const RGB = /^\d{1,3}, \d{1,3}, \d{1,3}$/;

test('theme: 지금 쓰는 테마와 일정에 적힌 테마가 모두 목록에 있다', () => {
  for (const id of [themeAt(Date.now()), ...THEME_SCHEDULE.map((p) => p.id)]) {
    assert.ok(isThemeId(id), id);
    assert.ok(THEMES[id], id);
  }
  assert.equal(isThemeId('nope'), false);
  assert.equal(isThemeId(1), false);
});

test('theme: 테마 이름마다 한 벌씩 있고, 이름이 맞다', () => {
  assert.deepEqual(
    ALL_THEMES.map((t) => t.id),
    [...THEME_IDS],
  );
  for (const id of THEME_IDS) assert.equal(THEMES[id].id, id);
});

test('theme: 색은 모두 #rrggbb 또는 "r, g, b" 모양이다', () => {
  for (const t of ALL_THEMES) {
    for (const [key, value] of Object.entries(t.ui)) {
      const ok = key.endsWith('-rgb') ? RGB.test(value) : COLOR.test(value);
      assert.ok(ok, `${t.id} ${key}: ${value}`);
    }
    for (const c of [t.floor.base, t.floor.tile, t.floor.dot, ...t.floor.glyphColors]) assert.match(c, COLOR, t.id);
    for (const c of t.weather?.colors ?? []) assert.match(c, COLOR, t.id);
    assert.ok(t.floor.glyphs.length > 0, t.id);
    assert.ok(t.tagline.length > 0 && t.tagline.length <= 24, `${t.id}: 타이틀 문구는 짧게`);
  }
});

test('theme: 기본 테마는 원래 문구를 쓰고, style.css 의 첫 화면 색과 같다', () => {
  assert.equal(THEMES.default.tagline, GAME_TAGLINE);
  const css = readFileSync(new URL('./style.css', import.meta.url), 'utf8');
  const root = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
  for (const [key, value] of Object.entries(THEMES.default.ui) as [UiToken, string][]) {
    const m = root.match(new RegExp(`--${key}:\\s*([^;]+);`));
    assert.ok(m, `style.css :root 에 --${key} 가 없다`);
    assert.equal(m[1]!.trim(), value, `--${key}`);
  }
});

test('theme: 캐릭터 그림은 폭이 같고, 팔레트에 있는 색만 쓰고, 몸은 기본 그림과 같은 자리에 있다 (보이는 몸 = 맞는 몸)', () => {
  for (const t of ALL_THEMES) {
    for (const c of CHARACTER_IDS) {
      for (const [f, rows] of devFrames(t, c).entries()) {
        const base = CHARACTER_ART[c][f]!;
        const extra = rows.length - base.length;
        assert.ok(extra >= 0 && extra % 2 === 0, `${t.id} ${c}: 위로 솟은 만큼 아래에 빈 줄을 붙여 가운데를 맞춘다 (${rows.length}줄)`);
        const rise = extra / 2;
        for (const row of rows) {
          assert.equal(row.length, DEV_W, `${t.id} ${c}: ${row}`);
          for (const ch of row) assert.ok(ch === '.' || Object.hasOwn(PAL, ch), `${t.id}: 팔레트에 없는 글자 ${ch}`);
        }
        for (const row of rows.slice(rows.length - rise)) assert.match(row, /^\.+$/, `${t.id}: 아래에 붙인 줄은 비어 있다`);
        // 다리·몸통(아래 절반)은 기본 그림과 같다: 장식은 위쪽만 바꾼다
        const half = Math.floor(base.length / 2);
        assert.deepEqual(rows.slice(rise + half, rise + base.length), base.slice(half), `${t.id} ${c}: 몸 아래 절반`);
      }
    }
  }
});

test('theme: 크리스마스 산타 모자는 머리 위로 솟고, 걷다가 몸이 내려온 장면에서는 모자도 같이 내려온다', () => {
  for (const c of CHARACTER_IDS) {
    const [f0, f1] = devFrames(THEMES.christmas, c);
    assert.ok(f0!.length > CHARACTER_ART[c][0]!.length, c);
    const top = (rows: string[]): number => rows.findIndex((r) => /[^.]/.test(r));
    assert.equal(top(f1!) - top(f0!), top(CHARACTER_ART[c][1]!) - top(CHARACTER_ART[c][0]!), c);
  }
});

test('theme: 내리는 것은 너무 많지 않다 (화면 1만 픽셀당 3개 이하, 속도는 낮은 값이 먼저)', () => {
  for (const t of ALL_THEMES) {
    if (!t.weather) continue;
    assert.ok(t.weather.density > 0 && t.weather.density <= 3, t.id);
    assert.ok(t.weather.speed[0] > 0 && t.weather.speed[0] <= t.weather.speed[1], t.id);
    assert.ok(t.weather.colors.length > 0, t.id);
  }
});
