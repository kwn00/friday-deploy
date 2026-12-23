/** 티켓의 문구와, 지금 가야 할 자리를 고르는 일. 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다) */
import { FIELD_ITEMS, TICKETS, type TicketKind, type TicketMsg } from '@friday-deploy/shared';
import { EDGE_RANK } from './edge';
import type { TicketArt } from './ticket-art';

/** 티켓이 생겼다 (무엇을 하면 무엇을 받는지까지) / 해냈다 / 놓쳤다 */
export const ticketNewText = (kind: TicketKind): string => `🎫 ${TICKETS[kind].name}: ${TICKETS[kind].goal} → ${FIELD_ITEMS.chest.icon} 상자`;
export const TICKET_DONE = '✅ 티켓을 닫았어요';
export const TICKET_FAIL = '↪️ 티켓은 다음 담당자에게 넘어갔어요';

/** 자리 하나를 들렀다 (서버 지키기는 고리가 보여 주므로 말하지 않는다) */
export function ticketStepText(msg: Pick<TicketMsg, 'kind' | 'points' | 'got'>): string | null {
  if (msg.kind === 'deliver') return '📦 핫픽스를 받았어요. 이제 배달해요!';
  if (msg.kind === 'collect') return `📜 로그를 모았어요. ${msg.points.filter((_, i) => !visited(msg, i)).length}곳 남았어요`;
  return null;
}

/** i 번째 자리를 이미 들렀는지 */
export const visited = (msg: Pick<TicketMsg, 'kind' | 'got'>, i: number): boolean => (msg.kind === 'collect' ? ((msg.got >> i) & 1) === 1 : msg.kind === 'deliver' && i < msg.got);

/** 아직 들르지 않은 자리 하나 */
export interface Spot {
  i: number;
  x: number;
  y: number;
  art: TicketArt;
  /** 지금 갈 수 있는 자리인지 (배달의 두 번째 자리는 첫 번째를 들른 뒤에) */
  open: boolean;
}

export function spotsOf(msg: Pick<TicketMsg, 'kind' | 'points' | 'got'>): Spot[] {
  const out: Spot[] = [];
  msg.points.forEach(([x, y], i) => {
    if (visited(msg, i)) return;
    const art: TicketArt = msg.kind === 'collect' ? 'log' : msg.kind === 'deliver' && i === 0 ? 'parcel' : 'server';
    out.push({ i, x, y, art, open: msg.kind !== 'deliver' || i === msg.got });
  });
  return out;
}

/** 화살표의 차례를 매긴 자리들. 자리가 여럿이면 가장 가까운 것만 티켓의 차례이고, 나머지는 쓰러진 동료보다 뒤다 (화살표 다섯 칸을 티켓 하나가 다 쓰지 않게) */
export function rankedSpots(msg: Pick<TicketMsg, 'kind' | 'points' | 'got'>, x: number, y: number): (Spot & { rank: number })[] {
  return spotsOf(msg)
    .filter((s) => s.open)
    .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))
    .map((s, n) => ({ ...s, rank: n === 0 ? EDGE_RANK.ticket : EDGE_RANK.mate + 0.5 }));
}
