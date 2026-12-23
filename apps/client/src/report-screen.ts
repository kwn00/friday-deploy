import type { AdrId, Postmortem, RunResult, StageId, UpgradeId } from '@friday-deploy/shared';

/**
 * 결과 화면의 장애 회고 (1.2.0): 다음 목표, 원인, 무기별 피해 막대, 분마다 처치, 총평, 고른 결정. 빈 영역은 index.html 의 #result-report.
 *
 * 뼈대: 아무것도 그리지 않는다 (5갈래가 채운다). 모든 문자열은 textContent 로 넣는다
 */
export interface ReportInput {
  /** 모양을 확인한 회고 (report.ts 의 parseReport). 없으면 null: 회고 없이 결과만 */
  report: Partial<Postmortem> | null;
  result: RunResult;
  stage: StageId;
  coop: boolean;
  /** 30분을 채웠다 / 전면 장애까지 이겼다 / 관전만 했다 */
  cleared: boolean;
  won: boolean;
  watched: boolean;
  /** 판이 끝날 때의 내 강화와 고른 결정 (회고를 받지 못했어도 보여 줄 수 있게) */
  up: Partial<Record<UpgradeId, number>>;
  adr: readonly AdrId[];
  /** 다음 목표로 보여 줄 업적 한 줄 (achievements.ts 의 nextGoal). 없으면 null. 내 최고 기록은 best.ts 로 안다 */
  goal: string | null;
}

export class ReportScreen {
  constructor(private readonly root: HTMLElement) {}

  /** 결과 창이 뜰 때마다 부른다 (앞 판의 것을 치우고 새로 그린다) */
  show(_input: ReportInput): void {
    this.root.classList.add('hidden');
    this.root.replaceChildren();
  }
}
