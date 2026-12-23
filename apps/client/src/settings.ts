/**
 * 설정 (1.2.0): 소리 크기, 화면 흔들림, 번쩍임, 피해 숫자, 진동. 이 브라우저에만 남는다. 판에는 아무 영향이 없다.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다). 여닫는 화면은 settings-screen.ts.
 */
export const SETTINGS_KEY = 'settings';
const FORMAT = 1;
export const VOLUME_MAX = 10;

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
  /** 첫 화면의 🔊 로 모두 껐다: 크기는 그대로 기억해 두었다가 다시 켜면 돌아온다 */
  mute: boolean;
  /** navigator.vibrate 가 있을 때만 쓴다 */
  vibrate: boolean;
}

export const DEFAULT_LOOK: LookSettings = { shake: 1, flash: true, numbers: 'all' };
export const DEFAULT_SETTINGS: Settings = { ...DEFAULT_LOOK, sfx: VOLUME_MAX, music: VOLUME_MAX, mute: false, vibrate: true };

/** 저장된 것이 없을 때의 값. calm: 기기에서 동작 줄이기를 켰다. legacy: 1.1.1 까지 쓰던 'sfx'·'music' ('0' 이면 껐다) */
export function defaultsFor(calm: boolean, legacy: { sfx: string | null; music: string | null }): Settings {
  return {
    ...DEFAULT_SETTINGS,
    ...(calm ? { shake: 0 as const, flash: false } : {}),
    sfx: legacy.sfx === '0' ? 0 : VOLUME_MAX,
    music: legacy.music === '0' ? 0 : VOLUME_MAX,
  };
}

/** 한 칸씩 모양을 확인한다: 아는 값일 때만 받는다 (손으로 고쳤거나 다음 버전이 적은 값도 들어올 수 있다) */
const CHECK: { [K in keyof Settings]: (v: unknown) => v is Settings[K] } = {
  shake: (v): v is Settings['shake'] => v === 0 || v === 0.5 || v === 1,
  flash: (v): v is boolean => typeof v === 'boolean',
  numbers: (v): v is Settings['numbers'] => v === 'all' || v === 'crit' || v === 'off',
  sfx: (v): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= VOLUME_MAX,
  music: (v): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= VOLUME_MAX,
  mute: (v): v is boolean => typeof v === 'boolean',
  vibrate: (v): v is boolean => typeof v === 'boolean',
};
const KEYS = Object.keys(CHECK) as (keyof Settings)[];

/** 저장된 문자열 → 설정. 없거나 망가진 칸은 base 의 값 */
export function readSettings(raw: string | null, base: Settings): Settings {
  const out: Settings = { ...base };
  let data: unknown;
  try {
    data = JSON.parse(raw ?? 'null');
  } catch {
    return out;
  }
  if (typeof data !== 'object' || data === null || (data as { v?: unknown }).v !== FORMAT) return out;
  for (const key of KEYS) {
    const v = (data as Record<string, unknown>)[key];
    if (CHECK[key](v)) (out as unknown as Record<string, unknown>)[key] = v;
  }
  return out;
}

/**
 * 설정 → 저장할 문자열. base 와 다른 것만 적는다: 소리만 바꾼 사람이 나중에 기기의 동작 줄이기를 켜면 흔들림과 번쩍임도 따라 꺼지게.
 * 소리 크기는 늘 적는다: 옮겨 온 예전 값(sfx·music)이 나중에 바뀌어도(1.1.1 로 되돌렸다 오는 등) 여기서 정한 것이 이긴다
 */
export function writeSettings(s: Settings, base: Settings): string {
  const out: Record<string, unknown> = { v: FORMAT };
  for (const key of KEYS) if (key === 'sfx' || key === 'music' || s[key] !== base[key]) out[key] = s[key];
  return JSON.stringify(out);
}

/** 지금 들리는 크기 (모두 껐으면 0) */
export const volumeOf = (s: Settings, which: 'sfx' | 'music'): number => (s.mute ? 0 : s[which]);
export const audible = (s: Settings): boolean => volumeOf(s, 'sfx') > 0 || volumeOf(s, 'music') > 0;

/** 첫 화면의 🔊: 들리면 모두 끄고, 안 들리면 켠다. 둘 다 0 으로 내려 둔 것이면 켤 크기가 없으니 처음 크기로 */
export function toggleMute(s: Settings): Settings {
  if (audible(s)) return { ...s, mute: true };
  const silent = s.sfx === 0 && s.music === 0;
  return { ...s, mute: false, ...(silent ? { sfx: VOLUME_MAX, music: VOLUME_MAX } : {}) };
}

/** 소리 크기 하나를 바꾼다. 모두 꺼 둔 채로 바꾸면 그것만 켜진다 (화면에 0 으로 보이던 다른 하나는 0 그대로) */
export function withVolume(s: Settings, which: 'sfx' | 'music', v: number): Settings {
  const n = Math.max(0, Math.min(VOLUME_MAX, Math.round(Number.isFinite(v) ? v : 0)));
  const other = which === 'sfx' ? 'music' : 'sfx';
  return { ...s, [other]: volumeOf(s, other), [which]: n, mute: false };
}
