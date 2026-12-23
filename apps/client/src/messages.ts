import { ADR_CHOICES, ADR_KEY, ADR_TIMES, MAX_REROLLS, OFFER_TIMEOUT, TICKET_KINDS, TICKET_LIMIT, TICKET_STEPS, evolutionOf, isAdr, isUpgradeId, isWeapon, type AdrMsg, type ServerMsg, type TicketMsg } from '@friday-deploy/shared';

/**
 * 1.2.0 에 더한 서버 메시지의 모양 확인 (보물상자는 chest.ts). 서버가 보낸 것이라도 그대로 믿지 않는다: 아는 id, 정해진 범위의 수만 받고,
 * 하나라도 어긋나면 메시지를 통째로 버린다 (null). 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다)
 */
const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

export function parseAdr(raw: unknown): AdrMsg | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { t, n, choices, timeout, key, rerolls, rerollable } = raw as Record<string, unknown>;
  if (t !== 'adr' || !isInt(n, 1, ADR_TIMES.length) || key !== ADR_KEY + n) return null;
  if (!Array.isArray(choices) || choices.length < 1 || choices.length > ADR_CHOICES || !choices.every(isAdr) || new Set(choices).size !== choices.length) return null;
  if (!isInt(timeout, 0, OFFER_TIMEOUT) || !isInt(rerolls, 0, MAX_REROLLS) || typeof rerollable !== 'boolean') return null;
  return { t, n, choices: [...choices], timeout, key, rerolls, rerollable };
}

/** 동료의 진화: 아는 진화 무기일 때만 */
export function parseEvolved(raw: unknown): Extract<ServerMsg, { t: 'evolved' }> | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { t, by, id } = raw as Record<string, unknown>;
  if (t !== 'evolved' || !isInt(by, 0, Number.MAX_SAFE_INTEGER) || !isUpgradeId(id) || !isWeapon(id) || !evolutionOf(id)) return null;
  return { t, by, id };
}

const TICKET_STATES = ['new', 'step', 'done', 'fail', 'off'] as const;
/** 티켓의 자리는 캐릭터에게서 수백 픽셀이다. 맵이 끝이 없어 좌표 자체는 클 수 있다 */
const FAR = 1e7;

export function parseTicket(raw: unknown): TicketMsg | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { t, state, kind, points, r, left, got } = raw as Record<string, unknown>;
  if (t !== 'ticket') return null;
  const st = TICKET_STATES.find((s) => s === state);
  const kd = TICKET_KINDS.find((k) => k === kind);
  if (!st || !kd || !Array.isArray(points) || points.length < 1 || points.length > 4) return null;
  const spots: [number, number][] = [];
  for (const p of points as unknown[]) {
    if (!Array.isArray(p) || p.length !== 2 || !isInt(p[0], -FAR, FAR) || !isInt(p[1], -FAR, FAR)) return null;
    spots.push([p[0], p[1]]);
  }
  if (!isInt(r, 1, 500) || !isInt(left, 0, TICKET_LIMIT) || !isInt(got, 0, TICKET_STEPS)) return null;
  return { t, state: st, kind: kd, points: spots, r, left, got };
}
