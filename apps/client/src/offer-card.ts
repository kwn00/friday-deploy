import { UPGRADES, upgradeText, type AdrMsg, type Offer, type ServerMsg, type UpgradeId } from '@friday-deploy/shared';
import { adrCard, adrHead } from './adr-screen';
import { icon, node } from './dom';
import { completesPair, evolveHints } from './evolve';

/**
 * 고르는 창(레벨업, 결정)의 카드를 만든다. 여닫기와 누르기는 main.ts 의 showOffers 가 한다. 모든 문자열은 textContent 로 넣는다
 */

/** 고르는 창 하나에 필요한 것. 레벨업과 결정(ADR)이 같은 창을 쓴다 (0.4초 오터치 방지, 새로고침, 제한 시간이 모두 같다) */
export interface OfferWindow {
  /** 새로고침할 때 돌려보내는 열쇠 (서버가 보낸 값) */
  key: number;
  title: string;
  /** 제목 옆의 작은 표시 (없으면 빈 문자열) */
  badge: string;
  sub: string;
  /** 결정이면 카드가 문서 모양이고, 무기·패시브 칸 안내가 없다 */
  adr: boolean;
  /** 카드들 (누르기는 여는 쪽에서 붙인다)과, 강화 카드면 그것 (진화 안내) */
  cards: HTMLButtonElement[];
  offers: Offer[];
  timeout: number;
  rerolls: number;
  rerollable: boolean;
}

/** 이번에 고르면 몇 단계가 되는지: 새 것은 무기인지 패시브인지(어느 칸을 쓰는지) */
const tagOf = (o: Offer): string => {
  const def = UPGRADES[o.id];
  return o.level <= 1 ? `NEW ${def.kind === 'weapon' ? '무기' : '패시브'}` : `Lv.${o.level}/${def.max}`;
};

/** 레벨업의 카드 한 장 */
function offerCard(o: Offer): HTMLButtonElement {
  const def = UPGRADES[o.id];
  const btn = node('button', `offer offer--${def.kind}`);
  btn.type = 'button';
  const name = node('span', 'offer__name', def.name);
  name.append(' ', node('em', o.level >= def.max ? 'offer__max' : '', tagOf(o)));
  btn.append(icon('offer__icon', def.icon), name, node('span', 'offer__desc', upgradeText(o.id, o.level)));
  return btn;
}

export const levelupWindow = (m: Extract<ServerMsg, { t: 'levelup' }>): OfferWindow => ({
  key: m.level, title: '🎉 PR Merged!', badge: '', sub: '리뷰어가 보상을 하나 승인해줬다', adr: false,
  cards: m.offers.map(offerCard), offers: m.offers, timeout: m.timeout, rerolls: m.rerolls, rerollable: m.rerollable,
});

export const adrWindow = (m: AdrMsg): OfferWindow => ({
  key: m.key, ...adrHead(m.n), adr: true,
  cards: m.choices.map(adrCard), offers: [], timeout: m.timeout, rerolls: m.rerolls, rerollable: m.rerollable,
});

/**
 * 선택지 카드의 진화 안내 (이 무기·패시브를 재료로 쓰는 진화가 있고 아직 하지 않았으면. 패시브는 두 줄일 수 있다)와,
 * 이 카드로 짝이 맞는지(금빛 테두리), 화면 낭독기가 읽을 이름. 내 강화 단계(up)가 새로 오면 다시 부른다.
 * hints 가 false 면 안내 줄을 적지 않는다: 첫 판의 처음 두 번은 카드의 이름과 효과만 읽어도 벅차다
 */
export function paintOffer(btn: HTMLElement, o: Offer, up: Partial<Record<UpgradeId, number>>, hints: boolean): void {
  const def = UPGRADES[o.id];
  const lines = hints ? evolveHints(o.id, up, true) : [];
  const old = [...btn.querySelectorAll<HTMLElement>('.offer__evo')];
  if (old.length !== lines.length || old.some((line, i) => line.textContent !== lines[i])) {
    for (const line of old) line.remove();
    btn.append(...lines.map((line) => node('span', 'offer__evo', line)));
  }
  const pair = hints && completesPair(o.id, o.level, up);
  btn.classList.toggle('offer--pair', pair);
  const spoken = [def.name, o.level <= 1 ? `새 ${def.kind === 'weapon' ? '무기' : '패시브'}` : `${o.level}단계`, upgradeText(o.id, o.level), ...(pair ? ['진화의 짝이 맞아요'] : []), ...lines];
  btn.setAttribute('aria-label', spoken.join(', '));
}

/** 카드들이 한 줄에 몇 장인지 (화면 크기마다 다르다: 놓인 자리를 보고 센다. 방향키로 옮길 때 쓴다) */
export function columnsOf(cards: readonly HTMLElement[]): number {
  const top = cards[0]?.offsetTop;
  return Math.max(1, cards.filter((c) => c.offsetTop === top).length);
}
