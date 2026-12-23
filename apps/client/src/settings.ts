/**
 * 설정 (1.2.0): 소리 크기, 화면 흔들림, 번쩍임, 피해 숫자, 진동. 이 브라우저에만 남는다. 판에는 아무 영향이 없다.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다). 여닫는 화면은 settings-screen.ts.
 *
 * 뼈대: 모양과 기본값만 있다. 아직 읽지도 저장하지도 않는다 (5갈래가 채운다)
 */
export const SETTINGS_KEY = 'settings';

/** 그림에 쓰는 것 (render.ts 의 setLook) */
export interface LookSettings {
  /** 화면 흔들림의 세기: 0 끔, 0.5 약하게, 1 보통 */
  shake: 0 | 0.5 | 1;
  /** 맞은 적의 하얀 번쩍임과 큰 순간의 흰 번쩍임 */
  flash: boolean;
  numbers: 'all' | 'crit' | 'off';
}

export interface Settings extends LookSettings {
  /** 크기 0~10. audio.ts 의 setVolume 에는 10 으로 나눈 값을 넘긴다 */
  sfx: number;
  music: number;
  /** navigator.vibrate 가 있을 때만 쓴다 */
  vibrate: boolean;
}

export const DEFAULT_LOOK: LookSettings = { shake: 1, flash: true, numbers: 'all' };
export const DEFAULT_SETTINGS: Settings = { ...DEFAULT_LOOK, sfx: 10, music: 10, vibrate: true };
