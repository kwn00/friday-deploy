import type { Cue } from './sound-cues';

/**
 * 휴대폰의 진동 (1.2.0). 화면의 소리와 같은 순간(Cue)에 부른다. navigator.vibrate 가 없으면(아이폰) 아무 일도 하지 않는다.
 *
 * 뼈대: 울리지 않는다 (5갈래가 채운다. 켜고 끄는 것은 settings.ts 의 vibrate)
 */
export class Haptics {
  on = true;

  cue(_cue: Cue): void {}
}
