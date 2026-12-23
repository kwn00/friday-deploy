import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CHARACTER_IDS, GAME_TAGLINE, STAGE_TIME, THEME_IDS, THEME_SCHEDULE, isThemeId, themeAt } from '@friday-deploy/shared';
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
    for (const c of [...(t.weather?.colors ?? []), ...(t.weather?.backs ?? [])]) assert.match(c, COLOR, t.id);
    assert.ok(t.floor.glyphs.length > 0, t.id);
    assert.ok(t.tagline.length > 0 && t.tagline.length <= 24, `${t.id}: 타이틀 문구는 짧게`);
  }
});

test('theme: 문구에는 어느 테마든 게임의 목표가 있고, 기본 테마의 색은 style.css 의 첫 화면과 같다', () => {
  assert.ok(THEMES.default.tagline.startsWith(GAME_TAGLINE));
  for (const t of ALL_THEMES) assert.match(t.tagline, new RegExp(`, ${STAGE_TIME / 60}분 버티면 퇴근$`), t.id);
  // 짧은 세로 화면은 이 문구를 접고 조작 안내 자리에 목표만 적는다 (index.html)
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(html.split(`<span class="hint__goal">${STAGE_TIME / 60}분 버티면 퇴근!</span>`).length - 1, 2);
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

test('theme: 머리 장식(산타 모자, 양 뿔)은 머리 위로 솟고, 걷다가 몸이 내려온 장면에서는 장식도 같이 내려온다', () => {
  const top = (rows: string[]): number => rows.findIndex((r) => /[^.]/.test(r));
  for (const t of [THEMES.christmas, THEMES.newyear]) {
    assert.ok(t.hat, t.id);
    for (const c of CHARACTER_IDS) {
      const base = CHARACTER_ART[c];
      const worn = devFrames(t, c);
      for (const [f, rows] of worn.entries()) {
        assert.ok(rows.length > base[f]!.length, `${t.id} ${c}`);
        assert.equal(top(rows) - top(worn[0]!), top(base[f]!) - top(base[0]!), `${t.id} ${c} ${f}번 장면`);
      }
    }
  }
});

test('theme: 신년 색은 글자가 잘 읽힌다 (본문 7:1, 흐린 글씨 4.5:1 이상. 상자와 버튼 바탕 위에서)', () => {
  const rgb = (c: string): number[] => (c.startsWith('#') ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) : c.split(', ').map(Number));
  // WCAG 의 상대 밝기와 대비
  const lum = (c: string): number => {
    const [r, g, b] = rgb(c).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const ui = THEMES.newyear.ui;
  for (const bg of ['bg', 'bg-2', 'panel', 'btn-rgb', 'mine'] as const) {
    assert.ok(contrast(ui.text, ui[bg]) >= 7, `text / ${bg}: ${contrast(ui.text, ui[bg]).toFixed(2)}`);
    assert.ok(contrast(ui.muted, ui[bg]) >= 4.5, `muted / ${bg}: ${contrast(ui.muted, ui[bg]).toFixed(2)}`);
  }
});

test('theme: 내리는 것은 너무 많지 않다 (화면 1만 픽셀당 3개 이하, 속도는 낮은 값이 먼저)', () => {
  for (const t of ALL_THEMES) {
    if (!t.weather) continue;
    assert.ok(t.weather.density > 0 && t.weather.density <= 3, t.id);
    assert.ok(t.weather.speed[0] > 0 && t.weather.speed[0] <= t.weather.speed[1], t.id);
    assert.ok(t.weather.colors.length > 0, t.id);
    if (t.weather.backs) assert.equal(t.weather.backs.length, t.weather.colors.length, `${t.id}: 앞면마다 뒷면 색`);
  }
});
