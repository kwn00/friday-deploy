import type { Postmortem } from '@friday-deploy/shared';

/**
 * 장애 회고 (1.2.0): 서버가 over 에 실어 준 report 의 모양을 확인하고, 화면에 적을 것(원인, 무기별 비율, 총평)을 계산한다.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다). 그리는 것은 report-screen.ts.
 *
 * 뼈대: 모두 버린다 (5갈래가 채운다)
 */

/** 번호의 범위, 유한한 수, 길이를 확인하고 어긋난 칸만 뺀다. 남는 것이 없으면 null */
export function parseReport(_raw: unknown): Partial<Postmortem> | null {
  return null;
}
