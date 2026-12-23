/**
 * 소리 연주기 (Web Audio). 악보는 sounds.ts, 언제 낼지는 sound-cues.ts 와 main.ts 가 정한다.
 *
 * - 브라우저는 사용자가 화면을 한 번 누르기 전에는 소리를 내지 못하게 한다. 그래서 처음 누를 때 unlock() 으로 깨운다.
 * - 화면을 떠나면(다른 탭, 앱 전환) 멈추고, 돌아오면 이어서 낸다.
 * - 효과음과 음악은 따로 켜고 끈다. 같은 소리가 너무 자주·많이 겹치지 않게 Sfx 의 gap · voices 로 거른다.
 */
import { CALM_MOOD, Conductor, isLow, type Bar, type Mood } from './music-mood';
import { BAR_STEPS, MUSIC, SFX, type MusicId, type SfxId, type Track } from './sounds';
import type { Cue } from './sound-cues';
import { CUTOFF, CUTOFF_SECONDS, HEART_EVERY, compile, noiseBuffer, playHeart, playStep, playTone, type Song } from './synth';
import type { Theme } from './themes';
import type { ThemeTarget } from './apply-theme';

const MASTER = 1;
const SFX_BUS = 0.9;
const MUSIC_BUS = 0.5;
/** 메뉴·선택창이 열려 있을 때 음악 크기 */
const DUCKED = 0.35;
/** 위태로울 때: 심장 소리가 더해지는 만큼 음악을 조금 줄여 전체가 커지지 않게 */
const LOW_GAIN = 0.85;
/** 얼마나 앞서 음을 예약하는지 (초). 탭이 바빠도 끊기지 않게 */
const LOOKAHEAD = 0.15;

export class Sound implements ThemeTarget {
  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  /** 음악이 지나는 저역 필터: 위태롭거나 창이 떠 있으면 먹먹해진다 */
  private musicFilter: BiquadFilterNode | null = null;
  private noise: AudioBuffer | null = null;
  private sfxOn = true;
  private musicOn = true;
  /** 설정의 소리 크기 (0~1. setVolume) */
  private sfxVol = 1;
  private musicVol = 1;
  private ducked = false;
  /** 소리마다: 마지막으로 낸 시각(ms), 울리고 있는 것들이 끝나는 시각(초, ctx 기준) */
  private last = new Map<SfxId, number>();
  private playing = new Map<SfxId, number[]>();
  /** 경험치를 연달아 먹으면 음이 올라간다 */
  private gemStreak = 0;
  private gemAt = 0;
  private music: Partial<Record<MusicId, Track>> = {};
  private want: MusicId | null = null;
  private song: Song | null = null;
  private songId: MusicId | null = null;
  /** 마디마다 무엇을 낼지 (music-mood.ts)와 지금 내는 마디, 그 안의 칸 */
  private conductor: Conductor | null = null;
  private bar: Bar | null = null;
  private step = 0;
  private nextAt = 0;
  private feel: Mood = CALM_MOOD;
  /** 체력이 위태롭다 / 다음 심장 소리를 낼 시각 */
  private low = false;
  private heartAt = 0;
  private timer = 0;

  /** 화면을 떠났다 돌아온 뒤 아직 화면을 누르지 않았다 (다음에 누를 때 오디오를 새로 만든다) */
  private stale = false;

  constructor() {
    document.addEventListener('visibilitychange', () => {
      const ctx = this.ctx;
      if (!ctx) return;
      if (document.hidden) {
        this.stale = true;
        ctx.suspend().catch(() => {});
        return;
      }
      // 돌아왔다: 먼저 이어서 내 본다 (대부분의 브라우저는 이것으로 된다).
      // 아이폰 Safari 는 화면을 떠나면 오디오가 'interrupted' 로 멈추고 이어지지 않거나, 'running' 이라면서 소리가 안 나기도 한다.
      // 멈춘 채면 한 번 멈췄다 다시 켜 보고(알려진 우회법), 그래도 안 되면 다음에 화면을 누를 때 unlock() 이 새로 만든다.
      if (ctx.state === 'running') return;
      ctx
        .suspend()
        .catch(() => {})
        .then(() => ctx.resume())
        .catch(() => {});
    });
  }

  /**
   * 사용자가 화면을 눌렀을 때 부른다 (그 전에는 소리를 낼 수 없다). 여러 번 불러도 된다.
   * 화면을 떠났다 돌아온 뒤 처음 누를 때는 오디오를 새로 만든다: 멈춘 오디오가 되살아났는지 페이지에서는 알 수 없는 경우가 있어서
   * (아이폰 Safari 는 'running' 이라면서 소리가 안 나기도 한다), 누르는 순간 새로 만드는 것이 확실하다. 음악은 처음부터 다시 나온다.
   */
  unlock(): void {
    if (document.hidden) return;
    if (this.ctx && this.stale) {
      this.stale = false;
      const old = this.ctx;
      this.ctx = null;
      old.close().catch(() => {});
    }
    if (!this.ctx) this.build();
    const ctx = this.ctx;
    if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {});
  }

  /** 오디오와 소리 길(효과음·음악 → 압축기 → 전체 크기 → 스피커)을 만든다. 켜고 끈 설정은 지금 값을 따른다 */
  private build(): void {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const comp = ctx.createDynamicsCompressor();
    const master = ctx.createGain();
    master.gain.value = MASTER;
    comp.connect(master).connect(ctx.destination);
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.sfxGain();
    this.sfxBus.connect(comp);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicGain();
    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = this.cutoff();
    this.musicFilter.connect(this.musicBus);
    this.musicBus.connect(comp);
    this.noise = noiseBuffer(ctx);
    this.ctx = ctx;
    // 지난 오디오에서 울리던 소리의 기록과 곡의 위치, 다음 심장 소리의 시각은 새 오디오에서 의미가 없다 (시계가 0 부터 다시 간다)
    this.playing.clear();
    this.heartAt = 0;
    this.songId = null;
    if (!this.timer) this.timer = window.setInterval(() => this.schedule(), 25);
  }

  setTheme(theme: Theme): void {
    this.music = theme.music;
    // 같은 곡 이름이라도 테마가 바뀌면 다른 곡일 수 있다: 처음부터 다시
    this.songId = null;
  }

  setSfx(on: boolean): void {
    this.sfxOn = on;
    this.applySfxGain();
  }

  setMusicOn(on: boolean): void {
    this.musicOn = on;
    this.applyMusicGain();
  }

  /** 설정의 소리 크기 (저마다 0~1. 1 이 예전 크기다) */
  setVolume(sfx: number, music: number): void {
    this.sfxVol = Math.max(0, Math.min(1, sfx));
    this.musicVol = Math.max(0, Math.min(1, music));
    this.applySfxGain();
    this.applyMusicGain();
  }

  /** 판의 분위기 (music-mood.ts). 스냅샷마다 부른다. 층과 악절은 다음 마디부터, 먹먹함과 심장 소리는 바로 바뀐다 */
  mood(m: Mood): void {
    this.feel = m;
    const low = isLow(this.low, m.hp);
    if (low === this.low) return;
    this.low = low;
    this.heartAt = 0;
    this.applyMusicGain();
    this.applyCutoff();
  }

  /** 메뉴·선택창이 열려 있는 동안 음악을 줄인다 */
  duck(on: boolean): void {
    if (on === this.ducked) return;
    this.ducked = on;
    this.applyMusicGain();
    this.applyCutoff();
  }

  /** 틀 곡 (null 이면 끈다). 같은 곡이면 이어서 튼다 */
  playMusic(id: MusicId | null): void {
    this.want = id;
    // 판이 아니면 분위기도 없다 (위태로운 채로 끝난 판의 먹먹함이 타이틀까지 따라오지 않게)
    if (id !== 'game') this.mood(CALM_MOOD);
  }

  private cutoff(): number {
    return this.ducked ? CUTOFF.covered : this.low ? CUTOFF.low : CUTOFF.open;
  }

  private applyCutoff(): void {
    if (!this.ctx || !this.musicFilter) return;
    const f = this.musicFilter.frequency;
    const t = this.ctx.currentTime;
    // 귀는 주파수를 비율로 듣는다: 지금 값에서 지수로 옮긴다
    f.cancelScheduledValues(t);
    f.setValueAtTime(Math.max(20, f.value), t);
    f.exponentialRampToValueAtTime(this.cutoff(), t + CUTOFF_SECONDS);
  }

  private sfxGain(): number {
    return this.sfxOn ? SFX_BUS * this.sfxVol : 0;
  }

  private applySfxGain(): void {
    if (this.ctx && this.sfxBus) this.sfxBus.gain.setTargetAtTime(this.sfxGain(), this.ctx.currentTime, 0.02);
  }

  private musicGain(): number {
    return this.musicOn ? MUSIC_BUS * this.musicVol * (this.ducked ? DUCKED : this.low ? LOW_GAIN : 1) : 0;
  }

  private applyMusicGain(): void {
    if (this.ctx && this.musicBus) this.musicBus.gain.setTargetAtTime(this.musicGain(), this.ctx.currentTime, 0.1);
  }

  /** 화면 장면이 바뀔 때 생긴 소리들 (sound-cues.ts) */
  cue(c: Cue): void {
    if (c.id === 'gem') {
      const now = performance.now();
      this.gemStreak = now - this.gemAt < 450 ? Math.min(this.gemStreak + 1, 12) : 0;
      this.gemAt = now;
      this.play('gem', 2 ** (this.gemStreak / 12));
      return;
    }
    // 여러 마리가 한꺼번에 맞거나 쓰러지면 조금 크게 (한 번만 낸다)
    this.play(c.id, 1, c.n > 1 ? Math.min(1.6, 1 + Math.log2(c.n) * 0.2) : 1);
  }

  play(id: SfxId, pitch = 1, gain = 1): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxOn || ctx.state !== 'running' || !this.sfxBus) return;
    const def = SFX[id];
    const now = performance.now();
    if (now - (this.last.get(id) ?? -Infinity) < def.gap) return;
    const t = ctx.currentTime;
    const busy = (this.playing.get(id) ?? []).filter((end) => end > t);
    if (busy.length >= def.voices) return;
    this.last.set(id, now);
    let end = t;
    for (const tone of def.tones) end = Math.max(end, playTone(ctx, this.noise, tone, t, pitch, gain, this.sfxBus));
    busy.push(end);
    this.playing.set(id, busy);
  }

  /* ───────────── 음악 ───────────── */

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.musicBus || !this.musicFilter) return;
    // 음악을 꺼 두면 음을 만들지 않는다 (소리만 줄이는 것이 아니라). 다시 켜면 곡을 처음부터
    if (!this.musicOn) {
      this.songId = null;
      return;
    }
    if (this.want !== this.songId) {
      this.songId = this.want;
      const track = this.want ? (this.music[this.want] ?? MUSIC[this.want]) : null;
      this.song = track ? compile(track) : null;
      this.conductor = track ? new Conductor(track, this.want === 'game') : null;
      this.bar = null;
      this.step = 0;
      this.nextAt = ctx.currentTime + 0.05;
    }
    if (!this.song || !this.conductor) return;
    // 멈춰 있다 돌아왔으면(탭 전환 등) 밀린 음을 한꺼번에 내지 않고 지금부터 이어 간다
    if (this.nextAt < ctx.currentTime - 0.05) this.nextAt = ctx.currentTime + 0.05;
    while (this.nextAt < ctx.currentTime + LOOKAHEAD) {
      if (!this.bar || this.step >= BAR_STEPS) {
        this.bar = this.conductor.next(this.feel);
        this.step = 0;
      }
      playStep(ctx, this.noise, this.musicFilter, this.song, this.bar, this.step, this.nextAt);
      this.step++;
      this.nextAt += 60 / this.bar.bpm / 4;
    }
    // 위태로운 동안의 심장 소리. 필터를 지나지 않고, 창이 떠 있는 동안에는 쉰다
    if (!this.low || this.ducked) return;
    if (this.heartAt < ctx.currentTime) this.heartAt = ctx.currentTime + 0.05;
    while (this.heartAt < ctx.currentTime + LOOKAHEAD) {
      playHeart(ctx, this.heartAt, this.musicBus);
      this.heartAt += HEART_EVERY;
    }
  }
}
