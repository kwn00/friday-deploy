/**
 * 캐릭터 (0.9.0). 판을 시작할 때 시작 무기와 따로 고른다. 캐릭터마다 장점과 단점이 함께 있다 (특기).
 *
 * 순서가 곧 통신 번호다 (hello.char, 대기실의 char 메시지): 중간에 끼워 넣거나 순서를 바꾸지 말고 뒤에 추가할 것.
 * 0번(신입 개발자)이 기본값이고, 0.9.0 전과 똑같은 능력치다 (그래서 예전 기록은 모두 신입 개발자의 기록이다).
 *
 * 해금은 브라우저에만 남는다 (업적, apps/client/src/achievements.ts). 서버는 잠겼는지 모르고 목록의 번호면 받는다.
 * 그래서 어느 캐릭터도 다른 캐릭터보다 확실히 세지 않게 장단점을 맞춘다 (docs/SECURITY.md).
 * 실제 능력치는 서버 시뮬레이션만 쓴다 (stats.ts). 클라이언트는 이름·아이콘·설명만 쓴다.
 */

export const CHARACTER_IDS = ['junior', 'senior', 'startup', 'devops'] as const;
export type CharacterId = (typeof CHARACTER_IDS)[number];
export const DEFAULT_CHARACTER: CharacterId = CHARACTER_IDS[0];

/** 능력치 배율. 빠진 것은 1 (방어는 0) */
export interface CharacterMods {
  /** 최대 체력 배율 */
  hp?: number;
  /** 이동 속도 배율 */
  speed?: number;
  /** 한 대 맞을 때 줄어드는 피해 (테스트 커버리지에 더한다) */
  armor?: number;
  /** 무기 쿨다운 배율 (작을수록 자주 쏜다) */
  cd?: number;
  /** 경험치 줍는 범위 배율 */
  pickup?: number;
  /** 얻는 경험치 배율 */
  growth?: number;
  /** 피해량 배율 */
  might?: number;
}

export interface CharacterDef {
  name: string;
  /** 타일에 쓰는 짧은 이름 */
  short: string;
  icon: string;
  /** 고르는 화면의 한 줄 (장점과 단점) */
  blurb: string;
  mods: CharacterMods;
}

export const CHARACTERS: Record<CharacterId, CharacterDef> = {
  junior: { name: '신입 개발자', short: '신입', icon: '🧑‍💻', blurb: '무난하다. 처음이라면 이 사람', mods: {} },
  senior: { name: '시니어 개발자', short: '시니어', icon: '🧓', blurb: '체력 +30%, 방어 +1 / 이동 -15%', mods: { hp: 1.3, armor: 1, speed: 0.85 } },
  startup: { name: '스타트업 개발자', short: '스타트업', icon: '🏃', blurb: '이동 +15%, 쿨다운 -10% / 체력 -30%', mods: { speed: 1.15, cd: 0.9, hp: 0.7 } },
  devops: { name: '데브옵스 엔지니어', short: '데브옵스', icon: '🛠️', blurb: '줍기 +50%, 경험치 +10% / 피해 -10%', mods: { pickup: 1.5, growth: 1.1, might: 0.9 } },
};

export const isCharacter = (v: unknown): v is CharacterId => typeof v === 'string' && (CHARACTER_IDS as readonly string[]).includes(v);

/** 통신 번호 → 캐릭터. 정수가 아니거나 범위 밖이면 undefined */
export const characterAt = (i: unknown): CharacterId | undefined =>
  typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < CHARACTER_IDS.length ? CHARACTER_IDS[i] : undefined;

/** 캐릭터 → 통신 번호 */
export const characterIndex = (id: CharacterId): number => CHARACTER_IDS.indexOf(id);

/** 캐릭터의 능력치 배율 (모르는 값이면 기본 캐릭터) */
export const charMods = (id: unknown): CharacterMods => CHARACTERS[isCharacter(id) ? id : DEFAULT_CHARACTER].mods;
