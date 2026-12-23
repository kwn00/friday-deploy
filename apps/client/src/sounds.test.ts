import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL_THEMES } from './themes';
import { BOSS_BARS } from './music-mood';
import { BAR_STEPS, DRUMS, MUSIC, SFX, noteHz, parsePattern, partBars, type PartId, type Track } from './sounds';

test('sounds: 음 이름 → 주파수', () => {
  assert.equal(noteHz('A4'), 440);
  assert.ok(Math.abs(noteHz('C4') - 261.63) < 0.01);
  assert.ok(Math.abs(noteHz('A#4') - noteHz('Bb4')) < 1e-9);
  assert.throws(() => noteHz('H2'));
});

test('sounds: 악보 풀기 (길이, 쉼)', () => {
  assert.deepEqual(parsePattern('A4:2 -:2 C5'), {
    events: [
      { step: 0, len: 2, note: 'A4' },
      { step: 4, len: 1, note: 'C5' },
    ],
    steps: 5,
  });
  assert.throws(() => parsePattern('A4:0'));
});

test('sounds: 효과음은 짧고, 크기가 0~1 이고, 겹침 제한이 있다', () => {
  for (const [id, def] of Object.entries(SFX)) {
    assert.ok(def.tones.length > 0, id);
    assert.ok(def.voices >= 1 && def.voices <= 5, id);
    assert.ok(def.gap >= 30, `${id}: 너무 자주 울리면 뭉개진다`);
    for (const t of def.tones) {
      assert.ok(t.vol > 0 && t.vol <= 1, id);
      assert.ok(t.f > 0 && (t.to === undefined || t.to > 0), id);
      assert.ok((t.at ?? 0) + t.dur <= 1.5, `${id}: 1.5초 안에 끝나야 한다`);
    }
  }
});

const ALL_TRACKS: [string, Track][] = [...Object.entries(MUSIC), ...ALL_THEMES.flatMap((t) => Object.entries(t.music).map(([k, v]): [string, Track] => [`${t.id} ${k}`, v!]))];

test('sounds: 모든 곡(테마 곡 포함)의 모든 악절은 lead · bass · drums · arp 길이가 같고 마디(16칸)로 끝나며, 음 이름이 맞다', () => {
  for (const [track, tr] of ALL_TRACKS) {
    for (const [id, p] of Object.entries(tr.parts)) {
      const name = `${track} ${id}`;
      const lead = parsePattern(p.lead);
      const bass = parsePattern(p.bass);
      const drums = parsePattern(p.drums);
      const arp = p.arp === undefined ? null : parsePattern(p.arp);
      assert.equal(lead.steps % BAR_STEPS, 0, `${name}: lead ${lead.steps}칸`);
      assert.equal(bass.steps, lead.steps, `${name}: bass`);
      assert.equal(drums.steps, lead.steps, `${name}: drums`);
      if (arp) assert.equal(arp.steps, lead.steps, `${name}: arp`);
      for (const e of [...lead.events, ...bass.events, ...(arp?.events ?? [])]) assert.ok(noteHz(e.note) > 30 && noteHz(e.note) < 4200, `${name}: ${e.note}`);
      for (const e of drums.events) assert.ok((DRUMS as readonly string[]).includes(e.note), `${name}: 드럼 ${e.note}`);
    }
    for (const id of tr.form) assert.ok(tr.parts[id as PartId], `${track}: form 의 ${id} 가 없다`);
    assert.ok(tr.bpm >= 60 && tr.bpm <= 200, track);
    for (const v of [tr.leadVol, tr.bassVol, tr.drumVol]) assert.ok(v > 0 && v <= 1, track);
  }
});

test('sounds: 게임 곡은 AABACABC 로 돌고 한 바퀴가 약 116초다. 보스 악절은 네 마디, 결전 악절은 여덟 마디', () => {
  const g = MUSIC.game;
  assert.equal(g.form, 'AABACABC');
  const bars = Array.from(g.form).reduce((n, id) => n + partBars(g.parts[id as PartId]!), 0);
  assert.ok(Math.abs((bars * 4 * 60) / g.bpm - 116) < 1, `${bars}마디`);
  assert.equal(partBars(g.parts.boss!), BOSS_BARS);
  assert.equal(partBars(g.parts.finale!), 8);
});

/** 화음의 음들 (도 = 0) */
const CHORD = { Am: [9, 0, 4], F: [5, 9, 0], C: [0, 4, 7], G: [7, 11, 2], E: [4, 8, 11] } as const;
const pitchClass = (note: string): number => Math.round(69 + 12 * Math.log2(noteHz(note) / 440)) % 12;

test('sounds: 새 악절은 A 단조의 음만 쓰고(지나가는 음 하나 빼고), 마디의 첫 박과 셋째 박은 거의 화음의 음이다', () => {
  const verse = ['Am', 'F', 'C', 'G', 'Am', 'F', 'G', 'E'] as const;
  const plan = { B: verse, C: verse, boss: ['Am', 'Am', 'F', 'E'], finale: ['Am', 'G', 'F', 'E', 'Am', 'G', 'F', 'E'] } as const;
  for (const [id, chords] of Object.entries(plan) as [keyof typeof plan, readonly (keyof typeof CHORD)[]][]) {
    const p = MUSIC.game.parts[id]!;
    const lead = parsePattern(p.lead).events;
    const odd = lead.filter((e) => ![9, 11, 0, 2, 4, 5, 7, 8].includes(pitchClass(e.note)));
    assert.ok(odd.length <= 1, `${id}: 음계 밖 ${odd.map((e) => e.note).join(' ')}`);
    const strong = lead.filter((e) => e.step % 8 === 0);
    const inChord = strong.filter((e) => (CHORD[chords[Math.floor(e.step / BAR_STEPS)]!] as readonly number[]).includes(pitchClass(e.note)));
    assert.ok(inChord.length / strong.length >= 0.85, `${id}: ${inChord.length}/${strong.length}`);
    for (const e of [...parsePattern(p.arp!).events, ...parsePattern(p.bass).events.filter((b) => b.step % BAR_STEPS === 0)]) {
      assert.ok((CHORD[chords[Math.floor(e.step / BAR_STEPS)]!] as readonly number[]).includes(pitchClass(e.note)), `${id}: ${e.step}칸의 ${e.note}`);
    }
  }
});
