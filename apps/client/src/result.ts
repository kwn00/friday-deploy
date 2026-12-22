import { STAGE_TIME } from '@friday-deploy/shared';

/**
 * 결과 화면의 제목. 30분(월요일 아침)까지 버틴 판은 게임의 목표를 이룬 것이므로 실패 화면과 다르게 보여 준다.
 *
 * 기준은 서버가 준 결과의 시간 하나다. 함께 하기에서 도중에 들어온 사람은 본인이 함께 한 시간이 오고(room.ts 의 finish),
 * 순위표에 오르는(처음부터 함께 한) 사람은 판 전체의 시간이 온다. 그래서 순위표처럼 처음부터 함께 한 사람만 클리어로 본다. 관전만 한 사람은 직접 버틴 것이 아니라서 빼 둔다.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다). 화면에 넣는 것은 main.ts 가 textContent 로 한다.
 */
export interface ResultHead {
  cleared: boolean;
  title: string;
  sub: string;
}

/** time: 서버가 준 결과의 시간(초) / watched: 이번 판은 관전만 했다 */
export function resultHead(time: number, watched: boolean): ResultHead {
  // 30분을 넘기면 월요일 아침이 와서 곧 쓰러진다: 쓰러진 뒤에 읽어도 맞는 말로 적는다
  if (!watched && Number.isFinite(time) && time >= STAGE_TIME) {
    return { cleared: true, title: 'Deploy succeeded', sub: '월요일 아침까지 버텼어요! 수고했어요' };
  }
  return { cleared: false, title: 'Segmentation fault', sub: '(core dumped) — 장애 회고는 월요일에' };
}
