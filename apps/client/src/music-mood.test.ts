import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENEMY_IDS, type EnemyId, type Snapshot } from '@friday-deploy/shared';
import { BOSS_BARS, CALM_MOOD, Conductor, LAYER_AT, RUSH_BPM, isLow, layersOf, moodOf, type Mood } from './music-mood';
import { MUSIC, NEWYEAR_MUSIC } from './sounds';

const snap = (time: number, enemies: EnemyId[], hp = 100, alive = true): Snapshot =>
  ({ time, me: { hp, maxHp: 200, alive }, e: enemies.map((id, i) => [i, ENEMY_IDS.indexOf(id), 0, 0, 0, 0, 0, 0]) }) as unknown as Snapshot;

test('music-mood: 분위기는 스냅샷에서 읽는다. 왕버그와 월요일 아침은 큰 보스로 치지 않는다', () => {
  assert.deepEqual(moodOf(snap(90, ['bug', 'boss_bug', 'monday'])), { minute: 1.5, boss: false, hp: 0.5, finale: false });
  assert.deepEqual(moodOf(snap(600, ['bug', 'monolith'], 40)), { minute: 10, boss: true, hp: 0.2, finale: false });
  assert.deepEqual(moodOf(snap(1700, ['outage'], 0, false)), { minute: 1700 / 60, boss: true, hp: 1, finale: true }, '쓰러져 구경하는 동안에는 위태롭지 않다');
});

const at = (minute: number, over: Partial<Mood> = {}): Mood => ({ ...CALM_MOOD, minute, ...over });
const on = (m: Mood): string => Object.entries(layersOf(m)).filter(([, v]) => v).map(([k]) => k).join(' ');

test('music-mood: 층은 정한 분에 켜지고, 켜진 층은 30분까지 꺼지지 않는다', () => {
  assert.deepEqual([0, 2.99, 3, 7.99, 8, 14.99, 15, 24.99, 25, 29.99].map((m) => on(at(m))), [
    '', '', 'drums lead', 'drums lead', 'drums lead arp', 'drums lead arp', 'drums lead arp high', 'drums lead arp high', 'drums lead arp high rush', 'drums lead arp high rush',
  ]);
  assert.deepEqual(LAYER_AT, { drums: 3, arp: 8, high: 15, rush: 25 });
  assert.equal(on(at(1, { boss: true })), 'drums lead', '보스가 오면 이른 때라도 드럼과 가락이 들어온다');
  assert.equal(on(at(30.05)), 'rush', '30:00 뒤 월요일 아침이 오기까지는 베이스와 하이햇만');
  assert.equal(on(at(30.2)), 'drums lead arp high rush');
});

test('music-mood: 위태로움은 30% 에 켜지고 40% 를 넘어야 꺼진다', () => {
  let low = false;
  const seen = [1, 0.31, 0.3, 0.35, 0.4, 0.41, 0.35, 0.29].map((hp) => (low = isLow(low, hp)));
  assert.deepEqual(seen, [false, false, true, true, true, false, false, true]);
});

const GAME = MUSIC.game;
/** 마디마다의 분위기로 연주했을 때의 [악절 + 마디] */
const run = (moods: Mood[], c = new Conductor(GAME, true)): string[] => moods.map((m) => c.next(m)).map((b) => `${b.part}${b.bar}`);

test('music-mood: 보스가 없으면 form 의 차례로 돈다', () => {
  const parts = run(Array.from({ length: 72 }, () => at(5))).filter((b) => b.endsWith('0')).map((b) => b[0]).join('');
  assert.equal(parts, 'AABACABCA');
});

test('music-mood: 보스가 들락날락해도 보스 악절은 네 마디씩 이어지고, 끝나면 form 의 다음 악절을 처음부터', () => {
  const boss = at(5, { boss: true });
  const calm = at(5);
  // 두 마디 뒤 보스가 보였다가 바로 사라졌다
  assert.deepEqual(run([calm, calm, boss, calm, calm, calm, calm, calm]), ['A0', 'A1', 'boss0', 'boss1', 'boss2', 'boss3', 'A0', 'A1']);
  // 다섯째 마디에도 살아 있으면 네 마디를 한 번 더 채운다
  assert.deepEqual(run([boss, boss, boss, boss, boss, calm, calm, calm, calm]), ['boss0', 'boss1', 'boss2', 'boss3', 'boss0', 'boss1', 'boss2', 'boss3', 'A0']);
  // 마디마다 켜졌다 꺼졌다 해도 악절이 네 마디보다 짧게 토막 나지 않는다
  const seen = run(Array.from({ length: 40 }, (_, i) => (i % 3 === 0 ? boss : calm)));
  for (let i = 0; i < seen.length - BOSS_BARS; i++) if (seen[i] === 'boss0') assert.deepEqual(seen.slice(i, i + BOSS_BARS), ['boss0', 'boss1', 'boss2', 'boss3']);
});

test('music-mood: 보스가 오래 살아 있으면 보스 악절 여덟 마디마다 form 의 악절 하나를 끼운다', () => {
  const boss = at(18, { boss: true });
  const heads = (moods: Mood[]): string => run(moods).filter((b) => b.endsWith('0')).join(' ');
  // 4분 넘게 살아 있는 보스: 네 마디가 끝없이 되풀이되지 않고, 새 가락(B, C)까지 차례가 온다
  assert.equal(heads(Array.from({ length: 80 }, () => boss)), 'boss0 boss0 A0 boss0 boss0 B0 boss0 boss0 A0 boss0 boss0 C0 boss0 boss0 A0');
  // 쉬는 악절 도중에 보스가 쓰러지고 다음 보스가 오면 바로 보스 악절이다
  assert.deepEqual(run([...Array.from({ length: 10 }, () => boss), at(18), boss]).slice(8), ['A0', 'A1', 'A2', 'boss0']);
});

test('music-mood: 전면 장애는 다음 마디부터 결전 악절이고, 쓰러지면 바로 풀린다', () => {
  const fight = at(28, { boss: true, finale: true });
  assert.deepEqual(run([at(27), at(27, { boss: true }), fight, fight, at(29), at(29)]), ['A0', 'boss0', 'finale0', 'finale1', 'A0', 'A1']);
  const loop = run(Array.from({ length: 10 }, () => fight));
  assert.deepEqual(loop.slice(6), ['finale6', 'finale7', 'finale0', 'finale1']);
});

test('music-mood: 25분부터 두 마디마다 1bpm 씩 132 → 144, 온음 위로', () => {
  const c = new Conductor(GAME, true);
  assert.deepEqual([c.next(at(24.9)).bpm, c.next(at(24.9)).pitch], [132, 1]);
  const bars = Array.from({ length: 40 }, () => c.next(at(25)));
  assert.deepEqual(bars.slice(0, 6).map((b) => b.bpm), [132, 132, 133, 133, 134, 134]);
  assert.equal(Math.max(...bars.map((b) => b.bpm)), 132 + RUSH_BPM);
  assert.ok(bars.every((b) => Math.abs(b.pitch - 2 ** (2 / 12)) < 1e-9));
});

test('music-mood: A 만 있는 곡(신년)은 보스가 와도 그 곡을 이어 가고, 타이틀 곡은 분위기를 듣지 않는다', () => {
  const c = new Conductor(NEWYEAR_MUSIC.game!, true);
  assert.deepEqual(run([at(5), at(5, { boss: true }), at(28, { boss: true, finale: true })], c), ['A0', 'A1', 'A2']);
  const title = new Conductor(MUSIC.title, false);
  const b = Array.from({ length: 5 }, () => title.next(at(27, { boss: true })));
  assert.deepEqual(b.map((x) => x.bar), [0, 1, 2, 3, 0]);
  assert.ok(b.every((x) => x.bpm === MUSIC.title.bpm && x.pitch === 1 && x.layers.drums && !x.layers.arp));
});
