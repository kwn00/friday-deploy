import { ADRS, ADR_IDS, type AdrId, type Postmortem, type RunResult, type UpgradeId } from '@friday-deploy/shared';
import type { Goal } from './best';
import { icon, node } from './dom';
import { causeOf, dealtRows, paceBars, percent, shortNumber, verdictOf, type DealtRow, type PaceBar } from './report';

/**
 * 결과 화면의 장애 회고 (1.2.0). 5초 안에 세 가지를 알게 한다: 왜 죽었고(원인과 피하는 법), 무엇이 일했고(무기별 피해), 다음에 무엇을 할지(목표).
 * 앞의 둘은 새 업적보다 위(#result-why), 나머지는 그 아래(#result-report). 모든 문자열은 textContent 로 넣는다
 */
export interface ReportInput {
  /** 모양을 확인한 회고 (report.ts 의 parseReport). 없으면 null: 회고 없이 결과만 */
  report: Partial<Postmortem> | null;
  result: RunResult;
  /** 30분을 채웠다 / 전면 장애까지 이겼다 / 관전만 했다 */
  cleared: boolean;
  won: boolean;
  watched: boolean;
  /** 판이 끝날 때의 내 강화와 고른 결정 (회고를 받지 못했어도 보여 줄 수 있게) */
  up: Partial<Record<UpgradeId, number>>;
  adr: readonly AdrId[];
  /** 새 기록과 다음 목표 (best.ts 의 goalsOf). 없으면 빈 배열 */
  goals: readonly Goal[];
  /** 내가 쓰러진 때 (초. report.ts 의 fellAt). 모르면 null */
  fell: number | null;
}

export class ReportScreen {
  /** why: 목표와 원인, root: 무기별 피해부터 고른 결정까지 */
  constructor(
    private readonly why: HTMLElement,
    private readonly root: HTMLElement,
  ) {}

  /** 결과 창이 뜰 때마다 부른다 (앞 판의 것을 치우고 새로 그린다) */
  show(o: ReportInput): void {
    const r = o.report ?? {};
    const top: HTMLElement[] = [];
    for (const g of o.goals) top.push(node('p', `goal goal--${g.kind}`, g.text));
    const cause = o.watched ? null : causeOf(r.killer, o.fell);
    if (cause) {
      const box = node('div', 'cause');
      box.append(node('p', 'cause__head', cause.head), node('p', 'cause__why', cause.why), node('p', 'cause__tip', `👉 ${cause.tip}`));
      top.push(box);
    }
    this.why.replaceChildren(...top);
    this.why.classList.toggle('hidden', top.length === 0);

    const parts: HTMLElement[] = [];
    if (!o.watched) {
      const rows = dealtRows(r.dealt ?? [], r.evo);
      if (rows.length > 0) parts.push(this.dealt(rows));
      const bars = paceBars(r, o.result.time);
      if (bars.some((b) => b.kills > 0)) parts.push(this.pace(bars));
      const verdict = verdictOf(r, o.up, { won: o.won, time: o.result.time });
      if (verdict) parts.push(node('p', 'verdict', `📝 ${verdict}`));
      const chips = this.chips(o.adr.length > 0 ? o.adr : (r.adr ?? []).map(([i]) => ADR_IDS[i]!), r.tickets ?? 0);
      if (chips) parts.push(chips);
    }
    this.root.replaceChildren(...parts);
    this.root.classList.toggle('hidden', parts.length === 0);
  }

  /** 무기별 피해 막대. 화면 낭독기에는 표가 아니라 차례 있는 목록으로 읽힌다 */
  private dealt(rows: DealtRow[]): HTMLElement {
    const box = node('section', 'dealt');
    box.append(node('h3', 'report__title', '무기별 피해'));
    const list = node('ol', 'dealt__list');
    const top = Math.max(...rows.map((r) => r.share));
    for (const r of rows) {
      const li = node('li', `dealt__row${r.mvp ? ' dealt__row--mvp' : ''}${r.evolved ? ' dealt__row--evo' : ''}`);
      const name = node('span', 'dealt__name');
      name.append(node('span', 'dealt__label', r.name));
      if (r.mvp) name.append(node('b', 'dealt__mvp', 'MVP'));
      if (r.from) name.title = `${r.from} 의 몫까지`;
      const bar = node('span', 'dealt__bar');
      const fill = node('i');
      // 가장 큰 것을 가득 채운다: 몫이 고르게 나뉜 판에서도 차이가 보인다
      fill.style.width = `${Math.max(1, (r.share / top) * 100)}%`;
      bar.append(fill);
      li.append(icon('dealt__icon', r.icon), name, node('span', 'dealt__num', shortNumber(r.hp)), node('span', 'dealt__pct', percent(r.share)), bar);
      list.append(li);
    }
    box.append(list);
    return box;
  }

  /** 분마다 처치. 남은 분은 빈 자리로 둔다: 퇴근까지 얼마나 남았는지 보인다 */
  private pace(bars: PaceBar[]): HTMLElement {
    const box = node('section', 'pace');
    const best = bars.reduce((a, b) => (b.kills > a.kills ? b : a));
    box.append(node('h3', 'report__title', '분마다 잡은 버그'));
    const chart = node('div', 'pace__chart');
    chart.setAttribute('role', 'img');
    const said = bars.flatMap((b) => b.marks.map((m) => `${b.minute}분 ${m === '✨' ? '진화' : m === '📜' ? '결정' : '전면 장애'}`));
    chart.setAttribute('aria-label', [`가장 많이 잡은 때: ${best.minute}분에 ${best.kills.toLocaleString('ko-KR')}마리`, ...said].join(', '));
    for (const b of bars) {
      const col = node('span', `pace__col${b.lived ? '' : ' pace__col--left'}`);
      const bar = node('i', 'pace__bar');
      bar.style.height = `${b.kills > 0 ? Math.max(6, b.h * 100) : 0}%`;
      const marks = node('span', 'pace__marks');
      for (const m of b.marks) marks.append(node('span', 'pace__icon', m));
      col.append(marks, bar);
      chart.append(col);
    }
    const axis = node('p', 'pace__axis');
    axis.setAttribute('aria-hidden', 'true');
    axis.append(...['0분', '10', '20', '🌙 30'].map((t) => node('span', '', t)));
    box.append(chart, axis);
    return box;
  }

  /** 고른 결정의 도장과 닫은 티켓 */
  private chips(adr: readonly AdrId[], tickets: number): HTMLElement | null {
    if (adr.length === 0 && tickets === 0) return null;
    const list = node('ul', 'stamps');
    list.setAttribute('aria-label', '이번 판의 결정과 티켓');
    for (const id of adr) {
      const li = node('li', 'stamps__item');
      li.title = `${ADRS[id].good} / ${ADRS[id].cost}`;
      li.append(icon('stamps__icon', ADRS[id].icon), node('span', '', ` ${ADRS[id].name}`));
      list.append(li);
    }
    if (tickets > 0) {
      const li = node('li', 'stamps__item stamps__item--ticket');
      li.append(icon('stamps__icon', '🎫'), node('span', '', ` 티켓 ${tickets}개`));
      list.append(li);
    }
    return list;
  }
}
