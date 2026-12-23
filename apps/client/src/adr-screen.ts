import { ADRS, type AdrId } from '@friday-deploy/shared';
import { icon, node } from './dom';

/**
 * 결정(ADR) 창의 내용 (1.2.0). 창 자체(여닫기, 0.4초 오터치 방지, 새로고침, 제한 시간)는 레벨업과 같은 것을 쓴다 (main.ts 의 showOffers).
 * 카드는 문서 한 장이다: 이름 아래에 좋은 점(초록)과 대가(빨강. 잃는 것이 없으면 회색 '참고')를 따로 적고, 고르면 '승인됨' 도장을 찍는다. 모든 문자열은 textContent 로 넣는다
 */

/** 도장을 보여 주는 시간 (ms). 고른 것은 바로 서버에 보내고, 창만 이만큼 늦게 닫는다 */
export const STAMP_MS = 200;

/** 창의 제목과 부제. n: 이번 판의 몇 번째 결정인지 (1~4) */
export function adrHead(n: number): { title: string; badge: string; sub: string } {
  return { title: `ADR-${String(n).padStart(4, '0')}`, badge: '상태: 검토 중', sub: '이번 판의 규칙을 하나 정해요. 나중에 못 바꿔요' };
}

function clause(kind: 'good' | 'cost' | 'note', label: string, text: string): HTMLElement {
  const n = node('span', `offer__desc adr__line adr__line--${kind}`);
  n.append(node('b', 'adr__label', label), ' ', node('span', '', text));
  return n;
}

/** 카드 한 장 (누르기는 main.ts 가 붙인다). i: 몇 번째 카드인지 (키보드의 1~3) */
export function adrCard(id: AdrId): HTMLButtonElement {
  const def = ADRS[id];
  const btn = node('button', 'offer offer--adr');
  btn.type = 'button';
  const [kind, label] = def.downside ? (['cost', '대가'] as const) : (['note', '참고'] as const);
  btn.setAttribute('aria-label', `${def.name}. 좋은 점: ${def.good}. ${label}: ${def.cost}`);
  btn.append(icon('offer__icon', def.icon), node('span', 'offer__name', def.name), clause('good', '좋은 점', def.good), clause(kind, label, def.cost));
  return btn;
}

/** 고른 카드에 도장을 찍는다 */
export function stampCard(btn: HTMLElement): void {
  btn.classList.add('offer--approved');
  btn.append(icon('adr__stamp', '승인됨'));
}
