import type { BoardId } from '@friday-deploy/shared';

/**
 * 이 브라우저의 내 최고 기록 (1.2.0): localStorage 'best' = {"v":1,"solo-office":{time,kills,level}, ...}.
 * 견주는 규칙은 순위표와 같다 (버틴 시간, 같으면 처치 수). 서버로 보내지 않고, 판과 순위표에는 아무 영향이 없다.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다).
 *
 * 뼈대: 기록하지 않는다 (5갈래가 채운다)
 */
export const BEST_KEY = 'best';

export interface Best {
  time: number;
  kills: number;
  level: number;
}

/** raw 에 저장된 최고와 이번 기록을 견준다. best: 지금까지의 최고 (없으면 null), save: 새 기록이면 저장할 문자열 (아니면 null) */
export function noteBest(_raw: string | null, _board: BoardId, _run: Best): { best: Best | null; save: string | null } {
  return { best: null, save: null };
}
