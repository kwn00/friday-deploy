import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DEFAULT_SETTINGS, audible, defaultsFor, readSettings, toggleMute, volumeOf, withVolume, writeSettings } from './settings';

const NONE = { sfx: null, music: null };

test("설정: 처음 값과, 1.1.1 까지 쓰던 소리 끄기('0')를 크기 0 으로 옮기기", () => {
  assert.deepEqual(defaultsFor(false, NONE), DEFAULT_SETTINGS);
  assert.deepEqual(defaultsFor(false, { sfx: '1', music: '1' }), DEFAULT_SETTINGS);
  const old = defaultsFor(false, { sfx: '0', music: '1' });
  assert.deepEqual([old.sfx, old.music, old.mute], [0, 10, false]);
  // 모르는 값이면 켜진 채로
  assert.equal(defaultsFor(false, { sfx: 'x', music: '' }).sfx, 10);
  const calm = defaultsFor(true, NONE);
  assert.deepEqual([calm.shake, calm.flash, calm.numbers], [0, false, 'all'], '동작 줄이기: 흔들림과 번쩍임만 끈다');
});

test('설정: 저장했다 읽으면 같고, 바꾸지 않은 것은 기기의 기본을 따라간다', () => {
  const base = defaultsFor(false, NONE);
  const mine = { ...base, sfx: 3, music: 0, shake: 0.5 as const, numbers: 'crit' as const, vibrate: false };
  assert.deepEqual(readSettings(writeSettings(mine, base), base), mine);
  // 소리만 바꾼 뒤 기기에서 동작 줄이기를 켜면 흔들림도 꺼진다
  const sound = writeSettings({ ...base, sfx: 5 }, base);
  assert.deepEqual(readSettings(sound, defaultsFor(true, NONE)), { ...base, sfx: 5, shake: 0, flash: false });
  // 소리 크기는 옮겨 온 예전 값보다 여기서 정한 것이 이긴다
  assert.equal(readSettings(writeSettings(base, base), defaultsFor(false, { sfx: '0', music: '0' })).sfx, 10);
});

test('설정: 망가진 값은 칸마다 기본으로', () => {
  const base = defaultsFor(false, NONE);
  for (const raw of [null, '', '{', 'null', '[]', '7', '{"v":2,"sfx":1}', '{"sfx":1}']) assert.deepEqual(readSettings(raw, base), base, String(raw));
  const r = readSettings('{"v":1,"sfx":11,"music":2.5,"shake":2,"flash":"no","numbers":"toString","vibrate":0,"mute":1,"__proto__":{"x":1}}', base);
  assert.deepEqual(r, base);
  assert.equal(readSettings('{"v":1,"sfx":4,"music":-1}', base).sfx, 4, '맞는 칸은 살린다');
});

test('설정: 첫 화면의 🔊 는 크기를 잊지 않고 끄고 켠다', () => {
  const base = { ...defaultsFor(false, NONE), sfx: 3, music: 7 };
  const off = toggleMute(base);
  assert.equal(audible(off), false);
  assert.deepEqual([volumeOf(off, 'sfx'), volumeOf(off, 'music')], [0, 0]);
  assert.deepEqual(toggleMute(off), base);
  // 둘 다 0 으로 내려 둔 사람이 켜면 소리가 나야 한다
  const zero = toggleMute({ ...base, sfx: 0, music: 0 });
  assert.deepEqual([zero.sfx, zero.music, zero.mute], [10, 10, false]);
  // 꺼 둔 채로 효과음만 키우면 음악은 0 으로 보이던 그대로
  const one = withVolume(off, 'sfx', 5);
  assert.deepEqual([one.sfx, one.music, one.mute], [5, 0, false]);
  assert.deepEqual([withVolume(base, 'music', 99).music, withVolume(base, 'music', Number.NaN).music], [10, 0]);
});

test('설정: 바꾸면 렌더러·소리·진동에 바로 가고 저장된다 (main.ts 에 이어 붙인 자리)', () => {
  const main = readFileSync(new URL('./main.ts', import.meta.url), 'utf8');
  const apply = main.slice(main.indexOf('function applySettings('), main.indexOf('applySettings();\nel.soundBtn'));
  for (const call of ['sound.setVolume(', 'renderer.setLook(settings)', 'haptics.on = settings.vibrate', 'store.set(SETTINGS_KEY, writeSettings(next, settingsBase))']) assert.ok(apply.includes(call), call);
});
