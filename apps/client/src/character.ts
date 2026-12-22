/**
 * 캐릭터 고르기 (0.9.0): 타이틀과 대기실의 캐릭터 타일, 대기실 사람 목록의 아이콘에 쓰는 것.
 * 서버에는 목록의 번호(CHARACTER_IDS 의 순서)만 보낸다. 능력치는 서버가 정한다 (packages/shared/src/characters.ts).
 * 브라우저에는 캐릭터 id 로 기억한다. 잠긴 캐릭터(업적으로 열린다)는 고를 수 없다.
 *
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다). 화면에 넣는 것은 main.ts 가 textContent 로 한다.
 */
import { CHARACTERS, CHARACTER_IDS, DEFAULT_CHARACTER, characterIndex, isCharacter, type CharacterId } from '@friday-deploy/shared';
import { ACHIEVEMENTS, charLocked, charUnlockedBy, type Progress } from './achievements';
import { lockLine } from './unlock';

/** 브라우저 저장소(localStorage)의 키 */
export const CHARACTER_STORE = 'char';

export interface CharacterOption {
  id: CharacterId;
  /** 통신 번호 (hello.char, char 메시지) */
  index: number;
  icon: string;
  name: string;
  /** 타일의 짧은 이름 */
  short: string;
  /** 장점과 단점 한 줄 */
  blurb: string;
  locked: boolean;
  /** 잠겼으면 여는 방법 ("🌙 첫 퇴근: 금요일 사무실에서 30분 버티기"), 아니면 빈 문자열 */
  how: string;
  /** 잠긴 타일을 눌렀을 때 보여 주는 한 줄 ("🔒 시니어: 금요일 사무실에서 30분 버티면 열려요"), 아니면 빈 문자열 */
  lock: string;
}

/** 고를 수 있는 캐릭터들 (통신 번호 순서). 진행을 넘기지 않으면 모두 열린 것으로 본다 */
export function characterOptions(progress?: Progress): CharacterOption[] {
  return CHARACTER_IDS.map((id) => {
    const def = CHARACTERS[id];
    const locked = progress ? charLocked(progress, id) : false;
    const by = charUnlockedBy(id);
    const how = locked && by ? `${ACHIEVEMENTS[by].icon} ${ACHIEVEMENTS[by].name}: ${ACHIEVEMENTS[by].desc}` : '';
    return { id, index: characterIndex(id), icon: def.icon, name: def.name, short: def.short, blurb: def.blurb, locked, how, lock: locked ? lockLine(def.short, by) : '' };
  });
}

/** 타일에 마우스를 올렸을 때의 안내 */
export function characterTip(o: CharacterOption): string {
  return o.locked ? `🔒 ${o.name}\n여는 방법: ${o.how}` : `${o.name}\n${o.blurb}`;
}

/** 브라우저가 기억한 값 → 캐릭터. 없거나 모르는 값이거나 잠긴 캐릭터면 기본 캐릭터 */
export function readCharacter(raw: string | null | undefined, progress?: Progress): CharacterId {
  if (!isCharacter(raw)) return DEFAULT_CHARACTER;
  return progress && charLocked(progress, raw) ? DEFAULT_CHARACTER : raw;
}

/** 고른 캐릭터를 알려 주는 한 줄: "🧓 시니어 개발자 · 체력 +40%, 방어 +1 / 이동 -7%" */
export function characterLine(id: CharacterId): string {
  const def = CHARACTERS[id];
  return `${def.icon} ${def.name} · ${def.blurb}`;
}

/** 세로가 모자란 화면의 한 줄: 타일과 같은 짧은 이름으로 ("🧓 시니어 · 체력 +40%, 방어 +1 / 이동 -7%") */
export function characterBrief(id: CharacterId): string {
  const def = CHARACTERS[id];
  return `${def.icon} ${def.short} · ${def.blurb}`;
}

/** 캐릭터 이름 (보상 안내 등): "🧓 시니어 개발자" */
export const characterLabel = (id: CharacterId): string => `${CHARACTERS[id].icon} ${CHARACTERS[id].name}`;

/**
 * 서버가 사람 목록(roster)에 실어 준 캐릭터 → 아이콘과 이름. 모르는 값이면 null
 * (서버에서 온 값이라도 모양을 확인하고 쓴다. 아이콘과 이름은 우리 목록의 것만 화면에 넣는다)
 */
export function rosterCharacter(v: unknown): { id: CharacterId; icon: string; name: string } | null {
  if (!isCharacter(v)) return null;
  return { id: v, icon: CHARACTERS[v].icon, name: CHARACTERS[v].name };
}

/**
 * 순위표 한 줄의 사람별 캐릭터. 서버가 이름과 같은 수로 보냈으면 그대로,
 * 아니면(0.9.0 전 기록) 모두 신입이다 (그때는 캐릭터가 신입 하나였다)
 */
export function boardCharacters(charsBy: readonly CharacterId[] | undefined, members: number): CharacterId[] {
  if (charsBy && charsBy.length === members && charsBy.every(isCharacter)) return [...charsBy];
  return Array.from({ length: members }, () => DEFAULT_CHARACTER);
}
