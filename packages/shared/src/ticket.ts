/**
 * 장애 티켓 (1.2.0): 맵에 가끔 생기는 작은 임무. 해내면 그 자리에 보물상자가 놓이고, 못 해도 벌이 없다.
 * 서버가 사람의 자리로만 판정한다. 화면이 보내는 것은 없고, 스냅샷에도 넣지 않는다 (ticket 메시지가 드물게 간다).
 *
 * 뼈대: 모양과 수치, 부르는 자리만 있다. '3갈래' 라고 적힌 함수는 아직 아무 일도 하지 않는다 (티켓은 생기지 않는다)
 */
import type { TicketMsg } from './protocol';
import type { Player, World } from './sim';

export const TICKET_KINDS = ['guard', 'deliver', 'collect'] as const;
export type TicketKind = (typeof TICKET_KINDS)[number];

export interface TicketDef {
  name: string;
  icon: string;
  /** 무엇을 하면 되는지 (알림에 그대로 쓴다) */
  goal: string;
  /** 고른 사람에게서 놓는 거리(px), 자리의 수, 자리 하나의 반경(px) */
  dist: number;
  spots: number;
  r: number;
}

export const TICKETS: Record<TicketKind, TicketDef> = {
  /** 원 안에서 모두 합쳐 GUARD_SECONDS 초. 나가도 채운 만큼 남는다 */
  guard: { name: '서버 지키기', icon: '🖥️', goal: '원 안에서 8초', dist: 200, spots: 1, r: 90 },
  /** 두 곳을 차례로 */
  deliver: { name: '핫픽스 배달', icon: '📦', goal: '두 곳을 차례로', dist: 230, spots: 2, r: 26 },
  /** 세 곳을 아무 차례로 */
  collect: { name: '로그 수집', icon: '📜', goal: '흩어진 세 곳을 들르기', dist: 200, spots: 3, r: 26 },
};

/** 처음 생기는 때와 간격, 마지막으로 생길 수 있는 때 (게임 시간, 초) */
export const TICKET_FIRST = 150;
export const TICKET_EVERY = 150;
export const TICKET_LAST = 27.5 * 60;
/** 제한 시간(초) */
export const TICKET_LIMIT = 45;
/** 보스가 나오는 분의 처음 이만큼(초)은 미룬다 */
export const TICKET_BOSS_WAIT = 10;
/** 서버 지키기: 채울 시간(초)과, 둘 이상이 함께 있을 때 빨라지는 배율 */
export const GUARD_SECONDS = 8;
export const GUARD_TOGETHER = 1.5;
/** 서버 지키기의 진행을 화면에 보내는 칸 수 (한 칸 찰 때마다 보낸다) */
export const TICKET_STEPS = 16;

/** 지금 열려 있는 티켓 (World.ticket) */
export interface Ticket {
  kind: TicketKind;
  /** 가야 할 자리들 (deliver 는 이 차례로) */
  points: [number, number][];
  /** 채운 만큼. guard: 초, deliver: 들른 수, collect: 들른 자리의 비트 */
  got: number;
  /** 이 시각(게임 시간, 초)까지 */
  until: number;
}

/** 티켓의 시계와 기록 (World.tickets) */
export interface TicketClock {
  /** 다음 티켓이 생길 시각(게임 시간, 초) */
  next: number;
  /** 이번 판에 닫은(성공한) 티켓 수. 결과의 회고에 실린다 */
  closed: number;
}
export const newTicketClock = (): TicketClock => ({ next: TICKET_FIRST, closed: 0 });

/**
 * 3갈래: 티켓 한 틱: 때가 되면 만들고, 자리로 판정하고, 시간이 다 됐거나 결전이 시작되면(finale.ts 의 inFinale) 치운다.
 * 알릴 것이 있으면 world.events 에 { type: 'ticket', msg } 를 넣는다 (방의 모두에게 간다). 보상은 combat.ts 의 putChest 로 놓는다.
 * 경험치·아이템 뒤, 살리기 앞에 부른다. active: 이번 틱을 시작할 때 살아 있고 고르는 중이 아니던 사람 (그 뒤에 쓰러졌을 수 있다)
 */
export function tickTicket(_world: World, _active: readonly Player[], _dt: number): void {}

/**
 * 3갈래: 지금 열려 있는 티켓을 도중에 온 사람(이어받기, 도중 합류)에게 알리는 메시지. 없으면 null.
 * state 는 'step': 화면은 모르던 티켓이면 알림과 소리 없이 이어서 그린다. room.ts 가 부른다
 */
export function ticketNow(_world: World): TicketMsg | null {
  return null;
}
