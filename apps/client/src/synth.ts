/**
 * 음 하나를 만드는 악기들 (Web Audio). 언제 무엇을 낼지는 audio.ts 가 정한다.
 * 실시간 오디오와 파일로 굽는 오디오(OfflineAudioContext. 크기를 재거나 들어 볼 파일을 만들 때)가 같은 코드로 소리를 내게 따로 떼었다
 */
import { BAR_STEPS, noteHz, parsePattern, type Drum, type LeadVoice, type NoteEvent, type PartId, type Tone, type Track } from './sounds';
import type { Bar } from './music-mood';

/** 잡음 1초 (드럼과 폭발) */
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const len = ctx.sampleRate;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

/** 음 하나를 bus 로 낸다. 끝나는 시각(ctx 기준 초)을 돌려준다 */
export function playTone(ctx: BaseAudioContext, noise: AudioBuffer | null, tone: Tone, t0: number, pitch: number, gain: number, bus: AudioNode): number {
  const t = t0 + (tone.at ?? 0);
  const end = t + tone.dur;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(Math.max(0.0002, tone.vol * gain), t + 0.005);
  env.gain.exponentialRampToValueAtTime(0.0001, end);
  env.connect(bus);
  let src: AudioScheduledSourceNode;
  if (tone.wave === 'noise') {
    const n = ctx.createBufferSource();
    n.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = tone.f;
    filter.Q.value = 0.8;
    n.connect(filter).connect(env);
    src = n;
  } else {
    const osc = ctx.createOscillator();
    osc.type = tone.wave;
    osc.frequency.setValueAtTime(tone.f * pitch, t);
    if (tone.to) osc.frequency.exponentialRampToValueAtTime(tone.to * pitch, end);
    osc.connect(env);
    src = osc;
  }
  src.start(t);
  src.stop(end + 0.02);
  src.onended = () => env.disconnect();
  return end;
}

/* ───────────── 음악 ───────────── */

/** 미리 풀어 둔 악절: 칸 번호 → 그 칸에서 시작하는 음 */
interface Compiled {
  lead: Map<number, NoteEvent>;
  bass: Map<number, NoteEvent>;
  drums: Map<number, NoteEvent>;
  arp: Map<number, NoteEvent>;
}
export interface Song {
  track: Track;
  parts: Partial<Record<PartId, Compiled>>;
}

export function compile(track: Track): Song {
  const index = (src: string | undefined): Map<number, NoteEvent> => new Map(src === undefined ? [] : parsePattern(src).events.map((e) => [e.step, e]));
  const parts: Song['parts'] = {};
  for (const [id, p] of Object.entries(track.parts) as [PartId, NonNullable<Track['parts'][PartId]>][]) {
    parts[id] = { lead: index(p.lead), bass: index(p.bass), drums: index(p.drums), arp: index(p.arp) };
  }
  return { track, parts };
}

/** 층이 늘어도 전체가 예전보다 커지지 않게: 반주와 위 가락이 들어오면 원래 층을 그만큼 줄인다 (OfflineAudioContext 로 재서 맞춘 값) */
const ARP_VOL = 0.03;
const HIGH_VOL = 0.4;
const TRIM_ARP = 0.94;
const TRIM_HIGH = 0.93;
/** 보스와 결전의 악절은 베이스와 북이 촘촘해서 조금 줄인다 */
const TRIM_PART: Partial<Record<PartId, number>> = { boss: 0.84, finale: 0.9 };

/** 한 칸(16분음표)을 낸다. step: 마디 안의 칸 (0~15) */
export function playStep(ctx: BaseAudioContext, noise: AudioBuffer | null, bus: AudioNode, song: Song, bar: Bar, step: number, t: number): void {
  const part = song.parts[bar.part] ?? song.parts.A!;
  const tr = song.track;
  const s = bar.bar * BAR_STEPS + step;
  const stepLen = 60 / bar.bpm / 4;
  const { layers, pitch } = bar;
  const trim = (layers.arp ? TRIM_ARP : 1) * (layers.high ? TRIM_HIGH : 1) * (TRIM_PART[bar.part] ?? 1);
  const lead = part.lead.get(s);
  if (lead && layers.lead) {
    playLead(ctx, noise, tr.leadVoice, noteHz(lead.note) * pitch, t, lead.len * stepLen, tr.leadVol * trim, bus);
    if (layers.high) playTone(ctx, noise, { wave: 'triangle', f: noteHz(lead.note) * 2, dur: lead.len * stepLen * 0.7, vol: tr.leadVol * HIGH_VOL }, t, pitch, 1, bus);
  }
  const bass = part.bass.get(s);
  if (bass) playTone(ctx, noise, { wave: 'triangle', f: noteHz(bass.note), dur: bass.len * stepLen * 0.9, vol: tr.bassVol * trim }, t, pitch, 1, bus);
  const arp = part.arp.get(s);
  if (arp && layers.arp) playTone(ctx, noise, { wave: 'triangle', f: noteHz(arp.note), dur: stepLen * 0.95, vol: ARP_VOL }, t, pitch, 1, bus);
  const drum = part.drums.get(s);
  // 드럼 층이 없을 때는 하이햇과 방울만: 킥과 스네어 자리에는 작은 하이햇을 두어 박자가 비지 않게
  if (drum && layers.drums) playDrum(ctx, noise, drum.note as Drum, t, tr.drumVol * trim, bus);
  else if (drum) playDrum(ctx, noise, drum.note === 'j' ? 'j' : 'h', t, tr.drumVol * (drum.note === 'h' || drum.note === 'j' ? 1 : 0.6), bus);
}

function playLead(ctx: BaseAudioContext, noise: AudioBuffer | null, voice: LeadVoice, f: number, t: number, len: number, vol: number, bus: AudioNode): void {
  if (voice === 'bell') {
    // 종소리: 맑은 음 + 높은 배음, 길게 울리며 사라진다
    playTone(ctx, noise, { wave: 'sine', f, dur: Math.max(0.5, len), vol }, t, 1, 1, bus);
    playTone(ctx, noise, { wave: 'sine', f: f * 3.01, dur: 0.25, vol: vol * 0.35 }, t, 1, 1, bus);
  } else {
    playTone(ctx, noise, { wave: voice, f, dur: len * 0.85, vol }, t, 1, 1, bus);
  }
}

function playDrum(ctx: BaseAudioContext, noise: AudioBuffer | null, d: Drum, t: number, vol: number, bus: AudioNode): void {
  if (d === 'k') playTone(ctx, noise, { wave: 'sine', f: 150, to: 45, dur: 0.12, vol: 0.5 * vol }, t, 1, 1, bus);
  else if (d === 's') playTone(ctx, noise, { wave: 'noise', f: 1800, dur: 0.1, vol: 0.25 * vol }, t, 1, 1, bus);
  else if (d === 'h') playTone(ctx, noise, { wave: 'noise', f: 7000, dur: 0.03, vol: 0.12 * vol }, t, 1, 1, bus);
  else {
    // 방울: 높은 잡음을 짧게 두 번
    playTone(ctx, noise, { wave: 'noise', f: 8000, dur: 0.05, vol: 0.16 * vol }, t, 1, 1, bus);
    playTone(ctx, noise, { wave: 'noise', f: 9500, at: 0.04, dur: 0.06, vol: 0.12 * vol }, t, 1, 1, bus);
  }
}

/** 위태로울 때의 심장 소리 한 번 (쿵, 쿵). 60Hz 를 못 내는 작은 스피커를 위해 두 배 높은 소리를 조금 섞는다 */
export function playHeart(ctx: BaseAudioContext, t: number, bus: AudioNode): void {
  for (const [at, vol] of [[0, 0.2], [0.2, 0.13]] as const) {
    playTone(ctx, null, { wave: 'sine', f: 66, to: 54, at, dur: 0.17, vol }, t, 1, 1, bus);
    playTone(ctx, null, { wave: 'triangle', f: 132, to: 100, at, dur: 0.1, vol: vol * 0.4 }, t, 1, 1, bus);
  }
}
/** 심장이 뛰는 간격 (초) */
export const HEART_EVERY = 0.86;

/** 음악의 저역 필터가 여는 주파수 (Hz): 창이 떠 있음 / 위태로움 / 보통(걸러 내지 않는다). 바뀌는 데 0.3초 */
export const CUTOFF = { covered: 700, low: 900, open: 20_000 } as const;
export const CUTOFF_SECONDS = 0.3;
