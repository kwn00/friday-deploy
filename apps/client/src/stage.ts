/**
 * 스테이지 고르기: 타이틀과 대기실의 스테이지 타일에 쓰는 것.
 * 서버에는 목록의 번호(STAGE_IDS 의 순서)만 보낸다. 실제로 어느 스테이지가 되는지는 서버가 정한다
 * (새 방은 hello 의 번호, 함께 하기는 방장이 대기실에서 고른 것).
 * 브라우저에는 스테이지 id 로 기억한다 (목록의 순서가 바뀌어도 고른 스테이지가 바뀌지 않게).
 *
 * 잠금(0.9.0): 업적으로 열린다 (achievements.ts). 잠긴 스테이지는 타일이 잠긴 모양이고 고를 수 없다
 * (잠긴 것을 기억하고 있었다면 첫 스테이지로 돌아간다). 진행을 넘기지 않으면 모두 열린 것으로 본다.
 *
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다). 화면에 넣는 것은 main.ts 가 textContent 로 한다.
 */
import { DEFAULT_STAGE, STAGES, STAGE_IDS, isStageId, type StageId } from '@friday-deploy/shared';
import { ACHIEVEMENTS, stageLockedBy, stageUnlockedBy, type Progress } from './achievements';
import { lockLine } from './unlock';

/** 브라우저 저장소(localStorage)의 키 */
export const STAGE_STORE = 'stage';

export interface StageOption {
  id: StageId;
  /** 통신 번호 (hello.stage, stage 메시지) */
  index: number;
  icon: string;
  name: string;
  /** 짧은 설명 (고른 스테이지 아래 한 줄) */
  blurb: string;
  /** 아직 고를 수 없다 (해금 전) */
  locked: boolean;
  /** 잠겼으면 여는 방법 ("🕒 반차 생존: 금요일 사무실에서 15분 버티기"), 아니면 빈 문자열 */
  how: string;
  /** 잠긴 타일을 눌렀을 때 보여 주는 한 줄 ("🔒 레거시 지하실: 금요일 사무실에서 15분 버티면 열려요"), 아니면 빈 문자열 */
  lock: string;
}

/** 아직 열리지 않은 스테이지인지 (브라우저에 남은 업적으로 정한다). 첫 스테이지는 늘 열려 있다 */
export function stageLocked(id: StageId, progress?: Progress): boolean {
  if (id === DEFAULT_STAGE || !progress) return false;
  return stageLockedBy(progress, id);
}

/** 고를 수 있는 스테이지들 (통신 번호 순서) */
export function stageOptions(progress?: Progress): StageOption[] {
  return STAGE_IDS.map((id, index) => {
    const def = STAGES[id];
    const locked = stageLocked(id, progress);
    const by = stageUnlockedBy(id);
    const how = locked && by ? `${ACHIEVEMENTS[by].icon} ${ACHIEVEMENTS[by].name}: ${ACHIEVEMENTS[by].desc}` : '';
    return { id, index, icon: def.icon, name: def.name, blurb: def.blurb, locked, how, lock: locked ? lockLine(def.name, by) : '' };
  });
}

/** 타일에 마우스를 올렸을 때의 안내. 대기실에서 방장이 아니면 잠긴 스테이지도 잠긴 것으로 보이지 않는다 (locked: false) */
export function stageTip(o: StageOption, locked = o.locked): string {
  return locked && o.how ? `🔒 ${o.name}\n여는 방법: ${o.how}` : `${o.name}\n${o.blurb}`;
}

/** 브라우저가 기억한 값 → 스테이지. 없거나 모르는 값이거나 잠긴 스테이지면 첫 스테이지 */
export function readStage(raw: string | null | undefined, progress?: Progress): StageId {
  return isStageId(raw) && !stageLocked(raw, progress) ? raw : DEFAULT_STAGE;
}

/** 통신 번호 (hello.stage, stage 메시지) */
export const stageIndex = (id: StageId): number => STAGE_IDS.indexOf(id);

/** 고른 스테이지를 알려 주는 한 줄 (타일에 이름이 있으니 설명만): "더 많고 더 질긴 옛날 버그들". best: 이 브라우저의 최고 기록 (best.ts 의 bestLine). 있으면 설명 대신 그것 */
export function stageLine(id: StageId, best: string | null = null): string {
  return best ? `🏁 ${best}` : STAGES[id].blurb;
}

/** 세로가 모자란 화면의 한 줄: 다른 고르기의 설명과 자리를 함께 쓰므로 이름까지 ("🕯️ 레거시 지하실 · 더 많고 더 질긴 옛날 버그들"). best 는 stageLine 과 같다 */
export function stageBrief(id: StageId, best: string | null = null): string {
  const def = STAGES[id];
  return `${def.icon} ${def.name} · ${best ?? def.blurb}`;
}

/**
 * 서버가 사람 목록(roster)에 실어 준 스테이지 → 스테이지 id. 모르는 값이면 null
 * (서버에서 온 값이라도 모양을 확인하고 쓴다. 이름과 아이콘은 우리 목록의 것만 화면에 넣는다)
 */
export function rosterStage(v: unknown): StageId | null {
  return isStageId(v) ? v : null;
}
