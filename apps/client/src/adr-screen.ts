import { ADRS, type AdrId } from '@friday-deploy/shared';

/**
 * 결정(ADR) 창의 내용 (1.2.0). 창 자체(여닫기, 0.4초 오터치 방지, 새로고침, 제한 시간)는 레벨업과 같은 것을 쓴다 (main.ts 의 showOffers).
 *
 * 뼈대: 이름과 두 줄만 있는 카드다 (5갈래가 문서 모양과 '승인됨' 도장을 채운다). 모든 문자열은 textContent 로 넣는다
 */

/** 창의 제목과 부제. n: 이번 판의 몇 번째 결정인지 (1~4) */
export function adrHead(n: number): { title: string; sub: string } {
  return { title: `ADR-${String(n).padStart(4, '0')} · 상태: 검토 중`, sub: '한 번 정하면 못 바꿔요' };
}

function line(cls: string, text: string): HTMLElement {
  const n = document.createElement('span');
  n.className = cls;
  n.textContent = text;
  return n;
}

/** 카드 한 장 (누르기는 main.ts 가 붙인다) */
export function adrCard(id: AdrId): HTMLButtonElement {
  const def = ADRS[id];
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'offer offer--adr';
  btn.append(line('offer__icon', def.icon), line('offer__name', def.name), line('offer__desc', `👍 ${def.good}`), line('offer__desc offer__cost', `👎 ${def.cost}`));
  return btn;
}
