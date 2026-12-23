/**
 * 장애 티켓 (1.2.0): 맵에 가끔 생기는 작은 임무. 해내면 그 자리에 보물상자가 놓이고, 못 해도 벌이 없다.
 * 서버가 사람의 자리로만 판정한다. 화면이 보내는 것은 없고, 스냅샷에도 넣지 않는다 (ticket 메시지가 드물게 간다).
 */
import { ADR_TIMES } from './adr';
import { putChest } from './combat';
import { MAX_CHESTS } from './constants';
import { STAGES } from './content';
import { FINALE_TIME, inFinale } from './finale';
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

/**
 * 거리와 반경은 봇으로 맞췄다 (보통 실력, 티켓을 꼭 하러 가는 봇): 지키기 66%, 배달 51%, 수집 43%.
 * 배달 230 · 수집 200, 반경 26 으로는 39% 와 22% 였고, 14분 뒤의 수집은 40번에 한 번만 됐다
 */
export const TICKETS: Record<TicketKind, TicketDef> = {
  /** 원 안에서 모두 합쳐 GUARD_SECONDS 초. 나가도 채운 만큼 남는다 */
  guard: { name: '서버 지키기', icon: '🖥️', goal: '원 안에서 8초', dist: 200, spots: 1, r: 90 },
  /** 두 곳을 차례로 */
  deliver: { name: '핫픽스 배달', icon: '📦', goal: '두 곳을 차례로', dist: 200, spots: 2, r: 34 },
  /** 세 곳을 아무 차례로 */
  collect: { name: '로그 수집', icon: '📜', goal: '흩어진 세 곳 들르기', dist: 150, spots: 3, r: 34 },
};

/** 처음 생기는 때와 간격, 마지막으로 생길 수 있는 때 (게임 시간, 초) */
export const TICKET_FIRST = 150;
export const TICKET_EVERY = 150;
export const TICKET_LAST = 27.5 * 60;
/** 결전이 시작되는 때(FINALE_TIME)를 넘기는 티켓은 처음부터 그때까지만 준다 (남은 시간이 거짓말이 되지 않게). 남은 시간이 이보다 짧을 것이면 만들지 않는다: 가 보지도 못할 티켓이다 */
const TICKET_WORTH = 20;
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

/** 상자를 둘러 놓는 반경(px): 하나를 줍다가 옆의 것까지 열지 않게 (sim.ts 의 CHEST_REACH 보다 넓게) */
const CHEST_RING = 24;

/** 화면에 보내는 진행 (0~16): 서버 지키기는 찬 칸 수, 나머지는 센 값 그대로 */
const shownGot = (t: Ticket): number => (t.kind === 'guard' ? Math.min(TICKET_STEPS, Math.floor((t.got / GUARD_SECONDS) * TICKET_STEPS + 1e-9)) : t.got);

const msgOf = (world: World, t: Ticket, state: TicketMsg['state']): TicketMsg => ({
  t: 'ticket',
  state,
  kind: t.kind,
  points: t.points,
  r: TICKETS[t.kind].r,
  left: Math.max(0, Math.ceil(t.until - world.time - 1e-9)),
  got: shownGot(t),
});

const say = (world: World, t: Ticket, state: TicketMsg['state']): void => void world.events.push({ type: 'ticket', msg: msgOf(world, t, state) });

/** 고르고 있거나 곧 고르게 될 사람이 있는지: 그 창에 가려 새 티켓을 놓친다 */
const choosing = (p: Player): boolean => p.offers !== null || p.opening > 0 || p.adrDue.length > 0;

/** 지금은 새 티켓을 미룰 때인지: 보스가 막 나왔거나, 결정을 막 물을 때이거나, 누가 고르는 중이다 */
function notNow(world: World, alive: readonly Player[]): boolean {
  const { waves, extraBosses } = STAGES[world.stage];
  const minute = Math.floor(world.time / 60);
  if (world.time - minute * 60 < TICKET_BOSS_WAIT && (waves[minute]?.boss || extraBosses.some((b) => b.minute === minute))) return true;
  if (ADR_TIMES.some((at) => world.time >= at && world.time < at + 1)) return true;
  return alive.some(choosing);
}

/** 때가 됐으면 티켓을 하나 만든다. 종류와 자리는 비밀 난수로: 보이는 스폰을 보고 미리 알 수 없다 */
function open(world: World): void {
  const clock = world.tickets;
  if (world.time < clock.next || clock.next > TICKET_LAST || world.time > FINALE_TIME - TICKET_WORTH || world.overtime || inFinale(world)) return;
  const alive = [...world.players.values()].filter((p) => p.alive);
  if (alive.length === 0 || notNow(world, alive)) return;
  // 미룬 만큼 다음 것이 밀리지는 않는다 (늘 150초의 배수에서 센다)
  while (clock.next <= world.time) clock.next += TICKET_EVERY;
  const kind = TICKET_KINDS[Math.floor(world.secret() * TICKET_KINDS.length)]!;
  const anchor = alive[Math.floor(world.secret() * alive.length)]!;
  const first = world.secret() * Math.PI * 2;
  const { dist, spots } = TICKETS[kind];
  // 자리가 여럿이면 둘레에 3분의 1바퀴씩 떨어뜨린다: 배달은 두 번째 자리가 더 멀고, 수집은 한 바퀴를 돈다.
  // 정수로 맞춰 둔다: 화면이 받은 자리와 서버가 재는 자리가 같다
  const points = Array.from({ length: spots }, (_, i): [number, number] => {
    const a = first + (i * Math.PI * 2) / 3;
    return [Math.round(anchor.x + Math.cos(a) * dist), Math.round(anchor.y + Math.sin(a) * dist)];
  });
  world.ticket = { kind, points, got: 0, until: Math.min(world.time + TICKET_LIMIT, FINALE_TIME) };
  say(world, world.ticket, 'new');
}

/** 해냈다: 산 사람 수만큼 상자를 놓는다 (at: 놓을 자리의 가운데) */
function close(world: World, t: Ticket, at: readonly [number, number]): void {
  world.ticket = null;
  world.tickets.closed++;
  let n = 0;
  for (const p of world.players.values()) if (p.alive) n++;
  // 맵에 상자가 가득하면 넘치는 몫은 놓지 않는다: 보스가 남긴 오래된 상자를 여러 개 밀어내지 않게
  const free = MAX_CHESTS - world.items.reduce((sum, it) => sum + (it.kind === 'chest' ? 1 : 0), 0);
  n = Math.max(1, Math.min(n, free));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = n > 1 ? CHEST_RING : 0;
    putChest(world, at[0] + Math.cos(a) * r, at[1] + Math.sin(a) * r, [1, 0, 0, 0]);
  }
  say(world, t, 'done');
}

/**
 * 티켓 한 틱: 때가 되면 만들고, 자리로 판정하고, 시간이 다 됐거나 결전이 시작되면 치운다. 못 해도 벌은 없다.
 * 알릴 것은 world.events 에 넣는다 (방의 모두에게 간다): 생겼을 때, 한 칸 찰 때마다, 끝났을 때.
 * 경험치·아이템 뒤, 살리기 앞에 부른다. active: 이번 틱을 시작할 때 살아 있고 고르는 중이 아니던 사람 (그 뒤에 쓰러졌거나 창이 떴을 수 있다)
 */
export function tickTicket(world: World, active: readonly Player[], dt: number): void {
  const t = world.ticket;
  if (!t) return open(world);
  // 결전이 시작됐다: 남은 시간은 처음부터 그때까지였다. 놓친 것이 아니라 치우는 것이라 조용히 (결전의 첫 장면에 실패 알림이 끼어들지 않게)
  if (inFinale(world) || world.overtime) {
    world.ticket = null;
    return say(world, t, 'off');
  }
  const { r } = TICKETS[t.kind];
  const here = ([x, y]: readonly [number, number]): number => {
    let n = 0;
    for (const p of active) if (p.alive && p.offers === null && p.opening <= 0 && (p.x - x) ** 2 + (p.y - y) ** 2 <= r * r) n++;
    return n;
  };
  const was = shownGot(t);
  let last: readonly [number, number] = t.points[0]!;
  let done = false;
  if (t.kind === 'guard') {
    const n = here(last);
    if (n > 0) t.got = Math.min(GUARD_SECONDS, t.got + dt * (n > 1 ? GUARD_TOGETHER : 1));
    done = t.got >= GUARD_SECONDS - 1e-9;
  } else if (t.kind === 'deliver') {
    last = t.points[t.got]!;
    if (here(last) > 0) t.got++;
    done = t.got >= t.points.length;
  } else {
    t.points.forEach((spot, i) => {
      if (t.got & (1 << i) || here(spot) === 0) return;
      t.got |= 1 << i;
      last = spot;
    });
    done = t.got === (1 << t.points.length) - 1;
  }
  // 마지막 순간에 해냈으면 해낸 것이다 (시간은 그다음에 본다)
  if (done) return close(world, t, last);
  if (world.time >= t.until - 1e-9) {
    world.ticket = null;
    return say(world, t, 'fail');
  }
  if (shownGot(t) !== was) say(world, t, 'step');
}

/**
 * 지금 열려 있는 티켓을 도중에 온 사람(이어받기, 도중 합류)에게 알리는 메시지. 없으면 null.
 * state 는 'step': 화면은 모르던 티켓이면 알림과 소리 없이 이어서 그린다. room.ts 가 부른다
 */
export function ticketNow(world: World): TicketMsg | null {
  return world.ticket ? msgOf(world, world.ticket, 'step') : null;
}
