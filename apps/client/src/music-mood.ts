import { ENEMIES, ENEMY_IDS, type Snapshot } from '@friday-deploy/shared';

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

/** 음악의 층 */
export interface MusicLayers {
  drums: boolean;
  lead: boolean;
}

/** 4갈래: 이 분위기에서 낼 층. 뼈대는 예전처럼 모두 낸다 */
export function layersOf(_mood: Mood): MusicLayers {
  return { drums: true, lead: true };
}
