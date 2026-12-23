import { ENEMIES, ENEMY_IDS, type Snapshot } from '@friday-deploy/shared';
import { partBars, type PartId, type Track } from './sounds';

/**
 * 음악의 분위기 (1.2.0): 판의 시간, 큰 보스, 위태로움, 결전에 따라 어느 층을 낼지. 스냅샷에서 읽는다 (서버가 따로 알려 주지 않는다).
 * 이 파일은 화면(DOM)과 Web Audio 를 쓰지 않는다 (단위 테스트에서 검사한다). 연주는 audio.ts 의 Sound.mood 가 한다
 */
export interface Mood {
  /** 판의 시간(분, 소수). 판이 아니면 0 */
  minute: number;
  /** 큰 보스(왕버그와 월요일 아침 빼고)가 화면 둘레에 살아 있다 */
  boss: boolean;
  /** 남은 체력의 비율 (0~1). 언제 위태롭다고 볼지는 듣는 쪽이 정한다 (30% 에 켜고 40% 에 끈다) */
  hp: number;
  /** 전면 장애와 싸우는 중 */
  finale: boolean;
}

const BIG: readonly boolean[] = ENEMY_IDS.map((id) => ENEMIES[id].boss === true && id !== 'boss_bug' && id !== 'monday');
const OUTAGE = ENEMY_IDS.indexOf('outage');

export const CALM_MOOD: Mood = { minute: 0, boss: false, hp: 1, finale: false };

export function moodOf(s: Snapshot): Mood {
  return {
    minute: s.time / 60,
    boss: s.e.some((e) => BIG[e[1]]),
    hp: s.me.alive && s.me.maxHp > 0 ? s.me.hp / s.me.maxHp : 1,
    finale: s.e.some((e) => e[1] === OUTAGE),
  };
}

/** 음악의 층. 베이스는 늘 있다 */
export interface MusicLayers {
  /** 킥과 스네어. 없으면 하이햇(방울)만 */
  drums: boolean;
  lead: boolean;
  /** 화음을 잘게 나눈 반주 */
  arp: boolean;
  /** 한 옥타브 위의 가락 */
  high: boolean;
  /** 25분부터: 두 마디마다 빨라지고 온음 위로 */
  rush: boolean;
}

/** 모든 층이 예전처럼 나는 것 (타이틀 곡) */
export const PLAIN_LAYERS: MusicLayers = { drums: true, lead: true, arp: false, high: false, rush: false };

/** 층이 켜지는 시각 (분) */
export const LAYER_AT = { drums: 3, arp: 8, high: 15, rush: 25 } as const;
/** 30:00 부터 월요일 아침이 오기까지 (분): 모두 사라진 뒤의 고요. 베이스와 하이햇만 남는다 */
const HUSH: [number, number] = [30, 30.1];

/** 이 분위기에서 낼 층. 보스가 있으면 이른 시간이라도 드럼과 가락이 들어온다 */
export function layersOf(m: Mood): MusicLayers {
  const at = m.minute;
  if (at >= HUSH[0] && at < HUSH[1]) return { drums: false, lead: false, arp: false, high: false, rush: true };
  const fight = m.boss || m.finale;
  return { drums: fight || at >= LAYER_AT.drums, lead: fight || at >= LAYER_AT.drums, arp: at >= LAYER_AT.arp, high: at >= LAYER_AT.high, rush: at >= LAYER_AT.rush };
}

/** 체력이 위태로운지: 30% 에 켜고 40% 를 넘어야 끈다 (그 사이를 오르내려도 껐다 켰다 하지 않게) */
export const isLow = (was: boolean, hp: number): boolean => hp <= (was ? 0.4 : 0.3);

/** 다음에 낼 한 마디 */
export interface Bar {
  part: PartId;
  /** 그 악절의 몇 번째 마디인지 (0부터) */
  bar: number;
  layers: MusicLayers;
  bpm: number;
  /** 음을 올리는 배율 (온음 위 = 2 ** (2 / 12)) */
  pitch: number;
}

/** 25분부터 두 마디마다 1bpm 씩 이만큼까지 빨라진다 */
export const RUSH_BPM = 12;
const RUSH_PITCH = 2 ** (2 / 12);
/** 보스 악절은 한 번 시작하면 이만큼(마디)은 이어진다: 보스가 화면 끝을 들락날락해도 곡이 토막 나지 않게 */
export const BOSS_BARS = 4;
/** 보스가 살아 있어도 보스 악절은 이만큼(마디)까지만 잇고 form 의 악절 하나를 끼운다: 후반에는 보스가 몇 분씩 살아 있어서 네 마디만 되풀이됐다 */
export const BOSS_LOOP = 8;

/**
 * 마디마다 무엇을 낼지 정한다 (1.2.0). 악절은 마디의 경계에서만 바뀐다.
 * - 전면 장애가 있으면 결전 악절 → 큰 보스가 있으면 보스 악절(네 마디씩, 여덟 마디마다 form 의 악절 하나를 끼워서) → 아니면 form 의 차례
 * - 보스 악절에서 돌아오면 form 의 다음 악절을 처음부터: 끊긴 데서 이으면 가락이 어디쯤인지 알 수 없다
 */
export class Conductor {
  private part: PartId = 'A';
  private bar = 0;
  /** form 에서 다음에 낼 악절 */
  private at = 0;
  /** 보스 악절을 다 냈고 그 보스가 아직 살아 있다: 지금 악절이 끝나야 보스 악절로 돌아간다 */
  private breather = false;
  /** 빨라지기 시작한 뒤의 마디 수 */
  private rushed = 0;

  constructor(
    private readonly track: Track,
    /** 판의 분위기를 따르는 곡인지 (타이틀 곡은 언제나 그대로) */
    private readonly game: boolean,
  ) {
    this.begin();
  }

  /** form 의 다음 악절로 */
  private begin(): void {
    const id = (this.track.form[this.at % this.track.form.length] ?? 'A') as PartId;
    this.at++;
    this.part = this.track.parts[id] ? id : 'A';
    this.bar = 0;
  }

  private bars(id: PartId): number {
    return partBars(this.track.parts[id]!);
  }

  next(m: Mood): Bar {
    if (!this.game) {
      if (this.bar >= this.bars(this.part)) this.begin();
      return { part: this.part, bar: this.bar++, layers: PLAIN_LAYERS, bpm: this.track.bpm, pitch: 1 };
    }
    const fight = this.part === 'boss' || this.part === 'finale';
    if (!m.boss) this.breather = false; // 새로 온 보스에는 바로 바뀐다
    const boss = m.boss && !!this.track.parts.boss && (this.part === 'boss' ? this.bar < BOSS_LOOP : !this.breather || this.bar >= this.bars(this.part));
    if (m.finale && this.track.parts.finale) {
      if (this.part !== 'finale') this.enter('finale');
    } else if (boss && this.part !== 'finale') {
      if (this.part !== 'boss') this.enter('boss');
      this.breather = false;
    } else if (this.part === 'finale' || (this.part === 'boss' && this.bar >= BOSS_BARS && this.bar % BOSS_BARS === 0)) {
      this.begin();
      this.breather = m.boss;
    }
    if (!fight && this.part !== 'boss' && this.part !== 'finale' && this.bar >= this.bars(this.part)) this.begin();
    const layers = layersOf(m);
    const bpm = this.track.bpm + (layers.rush ? Math.min(RUSH_BPM, Math.floor(this.rushed / 2)) : 0);
    this.rushed = layers.rush ? this.rushed + 1 : 0;
    return { part: this.part, bar: this.bar++ % this.bars(this.part), layers, bpm, pitch: layers.rush ? RUSH_PITCH : 1 };
  }

  private enter(id: PartId): void {
    this.part = id;
    this.bar = 0;
  }
}
