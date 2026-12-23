import { GUARD_SECONDS, TICKET_STEPS, type Snapshot, type TicketMsg } from '@friday-deploy/shared';
import type { Mark, WorldLayer, WorldView } from './layers';
import type { SfxId } from './sounds';
import { bake, labelSprite, upscale, type Sprite } from './sprites';
import { TICKET_ART, type TicketArt } from './ticket-art';
import { TICKET_DONE, TICKET_FAIL, rankedSpots, spotsOf, ticketNewText, ticketStepText, type Spot } from './ticket-text';
import type { ToastFn } from './toasts';

/**
 * 장애 티켓의 화면 (1.2.0): 바닥의 하늘색 원과 진행 고리(적의 빨강과 구분한다), 배달·수집의 빛기둥, 화면 끝 화살표, 알림과 소리.
 * 판정은 서버가 한다: 여기는 ticket 메시지를 기억했다가 그릴 뿐이다.
 *
 * 적의 공격은 '붉은 채움 + 흰 테두리'다. 티켓은 채우지 않고 '하늘색 점선이 천천히 돈다'로 두어, 색을 가리지 못해도 모양으로 갈린다.
 */
export interface TicketHost {
  toast: ToastFn;
  /** 'ticketNew' | 'ticketDone' | 'ticketFail', 자리 하나를 들렀을 때는 'pickup' */
  play: (id: SfxId) => void;
}

const NONE: readonly Mark[] = [];
const SKY = '#89dceb';
const DARK = '#11111b';
const LATE = '#f9e2af';
/** 남은 시간이 이만큼(초) 아래면 노랗게 깜빡인다 */
const HURRY = 10;
/** 서버 지키기의 글이 놓이는 높이: 원의 가운데에서 위로 (논리 픽셀) */
const GUARD_WORD = -38;
/** 진행 고리가 새 값으로 따라가는 빠르기 (초) */
const EASE = 0.18;
/** 자리를 들렀거나 해냈을 때 퍼지는 고리 (ms) */
const PULSE_MS = 550;

/** 티켓과 살리기의 작은 그림을 지금 배율로 (배율이 바뀔 때만 다시 굽는다) */
const baked = new Map<TicketArt, Sprite>();
const scaled = new Map<string, Sprite>();
export function ticketSprite(id: TicketArt, S: number): Sprite {
  const key = `${id}${S}`;
  let s = scaled.get(key);
  if (!s) {
    let base = baked.get(id);
    if (!base) baked.set(id, (base = bake(TICKET_ART[id])));
    if (scaled.size > 16) scaled.clear();
    scaled.set(key, (s = upscale(base, S)));
  }
  return s;
}
/** 화살표와 표시의 상자 안에 가운데 맞춰 그린다 */
export const drawTicketArt = (ctx: CanvasRenderingContext2D, id: TicketArt, x: number, y: number, S: number): void => {
  const s = ticketSprite(id, S);
  ctx.drawImage(s, x - (s.width >> 1), y - (s.height >> 1));
};

/** 월드에 적는 짧은 글 (남은 시간 등). 자주 바뀌므로 넘치면 비운다. 글꼴이 늦게 오면 다시 굽는다 */
const words = new Map<string, Sprite>();
document.fonts.addEventListener('loadingdone', () => words.clear());
export function drawWord(ctx: CanvasRenderingContext2D, text: string, color: string, x: number, top: number, S: number): void {
  const key = `${S}${color}${text}`;
  let s = words.get(key);
  if (!s) {
    if (words.size > 80) words.clear();
    words.set(key, (s = labelSprite(text, color, S)));
  }
  ctx.drawImage(s, Math.round(x - s.width / 2), Math.round(top));
}

export class TicketView implements WorldLayer {
  /** 이번 판에 닫은 티켓 수 (업적 '온콜 담당'. main.ts 의 noteAchievements 가 읽는다) */
  closed = 0;
  private cur: TicketMsg | null = null;
  /** 끝나는 때 (게임 시간, 초). 스냅샷의 시간으로 센다: 벽시계로 세면 일시정지에서 어긋난다. 스냅샷이 아직 없으면 null */
  private until: number | null = null;
  private time: number | null = null;
  /** 보이는 진행 (0~1): 서버가 16칸으로 끊어 보내는 것을 부드럽게 따라간다 */
  private shown = 0;
  private pulses: { x: number; y: number; r: number; at: number; color: string }[] = [];

  constructor(private readonly host: TicketHost) {}

  /** 티켓 소식을 받았다 (모양은 net.ts 가 확인했다). state 가 'step' 인데 모르던 티켓이면 이어서 그린다 (알림과 소리 없이) */
  receive(msg: TicketMsg, now: number): void {
    const was = this.cur;
    if (msg.state === 'done' || msg.state === 'fail' || msg.state === 'off') {
      this.cur = null;
      this.until = null;
      // 결전이 시작돼서 치웠다: 놓친 것이 아니니 조용히 지운다
      if (msg.state === 'off') return;
      if (msg.state === 'fail') {
        this.host.toast(TICKET_FAIL, 'item', { key: 'ticket' });
        this.host.play('ticketFail');
        return;
      }
      this.closed++;
      // 마지막으로 들른 자리 (모르던 티켓이면 마지막 자리)
      const at = (was && spotsOf(was).find((s) => s.open)) ?? { x: msg.points.at(-1)![0], y: msg.points.at(-1)![1] };
      this.pulse(at.x, at.y, msg.r, now, LATE);
      // 상자가 놓였다는 알림이 바로 뒤따른다: 덮이지 않게
      this.host.toast(TICKET_DONE, 'item', { key: 'ticket', pinned: true });
      this.host.play('ticketDone');
      return;
    }
    this.cur = msg;
    // 남은 시간은 올림한 초로 온다. 이미 세고 있으면 크게 어긋났을 때만 다시 맞춘다 (칸이 찰 때마다 1초씩 흔들리지 않게)
    const until = this.time === null ? null : this.time + msg.left;
    if (msg.state === 'new' || !was || this.until === null || (until !== null && Math.abs(until - this.until) > 1.5)) this.until = until;
    if (msg.state === 'new') {
      this.shown = 0;
      this.host.toast(ticketNewText(msg.kind), 'item', { key: 'ticket', pinned: true });
      this.host.play('ticketNew');
      return;
    }
    if (!was || was.kind !== msg.kind) {
      // 도중에 왔다: 이미 찬 만큼에서 시작한다
      this.shown = this.goal(msg);
      return;
    }
    const text = msg.got !== was.got ? ticketStepText(msg) : null;
    if (text === null) return;
    const left = new Set(spotsOf(msg).map((s) => s.i));
    for (const s of spotsOf(was)) if (!left.has(s.i)) this.pulse(s.x, s.y, msg.r, now, SKY);
    this.host.toast(text, 'item', { key: 'ticket' });
    this.host.play('pickup');
  }

  /** 새 판이 시작됐다: 이번 판에 센 것까지 비운다 (다시 붙었을 때는 reset 만 온다. 서버가 진행 중인 티켓을 다시 보낸다) */
  newRun(): void {
    this.closed = 0;
    this.reset();
  }

  reset(): void {
    this.cur = null;
    this.until = null;
    this.time = null;
    this.shown = 0;
    this.pulses = [];
  }

  push(snap: Snapshot): void {
    this.time = snap.time;
    if (this.cur && this.until === null) this.until = snap.time + this.cur.left;
  }

  private goal(t: TicketMsg): number {
    return t.kind === 'guard' ? t.got / TICKET_STEPS : 0;
  }

  /** 남은 시간(초, 올림) */
  private get left(): number {
    return this.until === null || this.time === null ? (this.cur?.left ?? 0) : Math.max(0, Math.ceil(this.until - this.time));
  }

  /** 자리에 적는 글: 남은 시간. 서버 지키기에서 서 있거나 채워 둔 것이 있으면 앞으로 더 서 있을 시간 (알림의 '8초', 차오르는 고리와 같은 말. 시간이 얼마 없으면 밖에서는 남은 시간) */
  private wordAt(v: WorldView, s: Spot, left: number, hurry: boolean): string {
    const t = this.cur!;
    const inside = Math.hypot(v.cx - s.x, v.cy - s.y) <= t.r;
    if (t.kind !== 'guard' || (!inside && (t.got === 0 || hurry))) return `${left}초`;
    return `앞으로 ${Math.max(1, Math.ceil((1 - this.goal(t)) * GUARD_SECONDS))}초`;
  }

  private pulse(x: number, y: number, r: number, at: number, color: string): void {
    this.pulses.push({ x, y, r, at, color });
  }

  /** 화면에 조금이라도 걸치는지 (r: 원의 반경, 빛기둥은 위로 솟으므로 아래쪽은 넉넉히) */
  private inView(v: WorldView, x: number, y: number, r: number): boolean {
    return Math.abs(x - v.cx) <= v.viewW + r && y - v.cy <= v.viewH + r + 70 && v.cy - y <= v.viewH + r + 30;
  }

  /** 바닥: 옅은 원과 그림 (경험치와 적 아래) */
  ground(v: WorldView): void {
    if (!this.cur) return;
    const { ctx, S } = v;
    for (const s of spotsOf(this.cur)) {
      if (!this.inView(v, s.x, s.y, this.cur.r)) continue;
      const X = v.sx(s.x);
      const Y = v.sy(s.y);
      ctx.fillStyle = SKY;
      ctx.globalAlpha = s.open ? 0.13 : 0.06;
      circle(ctx, X, Y, this.cur.r * S);
      ctx.fill();
      ctx.globalAlpha = s.open ? 1 : 0.45;
      const bob = v.calm || !s.open ? 0 : Math.round(Math.sin(v.now / 260 + s.i) * 2) * S;
      drawTicketArt(ctx, s.art, X, Y + bob, S);
    }
    ctx.globalAlpha = 1;
  }

  /** 테두리·진행 고리·빛기둥·남은 시간은 적과 무기 효과 위에: 후반의 떼 속에서도 보이게 */
  over(v: WorldView): void {
    const { ctx, S } = v;
    if (this.cur) {
      this.shown += (this.goal(this.cur) - this.shown) * (1 - Math.exp(-v.dt / EASE));
      const left = this.left;
      const hurry = left <= HURRY;
      const color = hurry && (v.calm || Math.floor(v.now / 250) % 2 === 0) ? LATE : SKY;
      ctx.save();
      for (const s of spotsOf(this.cur)) {
        if (!this.inView(v, s.x, s.y, this.cur.r)) continue;
        const X = v.sx(s.x);
        const Y = v.sy(s.y);
        const R = this.cur.r * S;
        this.drawRim(v, X, Y, R, s, color);
        if (this.cur.kind === 'guard') {
          if (this.shown > 0.004) this.drawProgress(ctx, X, Y, R, S);
        } else if (s.open) this.drawBeam(v, X, Y, S, s.i, color);
        // 서버 그림의 위(가운데에 서도 얼굴과 이름을 덮지 않게), 작은 원은 테두리 바로 아래에
        if (s.open) drawWord(ctx, this.wordAt(v, s, left, hurry), color, X, Y + (this.cur.kind === 'guard' ? GUARD_WORD : this.cur.r + 3) * S, S);
      }
      ctx.restore();
    }
    if (this.pulses.length === 0) return;
    this.pulses = this.pulses.filter((p) => v.now - p.at < PULSE_MS);
    ctx.save();
    for (const p of this.pulses) {
      const k = Math.max(0, (v.now - p.at) / PULSE_MS);
      const R = (p.r + (v.calm ? 4 : 30 * (1 - (1 - k) * (1 - k)))) * S;
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 3 * S;
      circle(ctx, v.sx(p.x), v.sy(p.y), R);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 천천히 도는 점선. 어두운 줄을 먼저 깔아 밝은 효과 위에서도 끊겨 보이지 않게 한다 */
  private drawRim(v: WorldView, X: number, Y: number, R: number, s: Spot, color: string): void {
    const { ctx, S } = v;
    ctx.globalAlpha = s.open ? 0.55 : 0.25;
    ctx.strokeStyle = DARK;
    ctx.lineWidth = 4 * S;
    circle(ctx, X, Y, R);
    ctx.stroke();
    ctx.globalAlpha = s.open ? 1 : 0.4;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2 * S;
    // 점선 한 마디가 원 둘레에 딱 떨어지게
    const n = Math.max(6, Math.round((R * Math.PI * 2) / (11 * S)));
    const unit = (R * Math.PI * 2) / n;
    ctx.setLineDash([unit * 0.6, unit * 0.4]);
    ctx.lineDashOffset = v.calm || !s.open ? 0 : -((v.now / 70) * S) % unit;
    circle(ctx, X, Y, R);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  /** 서버 지키기: 위에서부터 시계 방향으로 차오르는 굵은 고리 */
  private drawProgress(ctx: CanvasRenderingContext2D, X: number, Y: number, R: number, S: number): void {
    const from = -Math.PI / 2;
    const to = from + Math.PI * 2 * Math.min(1, this.shown);
    const pad = S / R;
    ctx.globalAlpha = 1;
    ctx.strokeStyle = DARK;
    ctx.lineWidth = 7 * S;
    ctx.beginPath();
    ctx.arc(X, Y, R, from - pad, to + pad);
    ctx.stroke();
    ctx.strokeStyle = '#eff1f5';
    ctx.lineWidth = 5 * S;
    ctx.beginPath();
    ctx.arc(X, Y, R, from, to);
    ctx.stroke();
    ctx.strokeStyle = SKY;
    ctx.lineWidth = 3 * S;
    ctx.beginPath();
    ctx.arc(X, Y, R, from, to);
    ctx.stroke();
  }

  /** 배달·수집: 하늘로 솟는 빛기둥. 위로 갈수록 옅다 */
  private drawBeam(v: WorldView, X: number, Y: number, S: number, seed: number, color: string): void {
    const { ctx } = v;
    const pulse = v.calm ? 0.5 : 0.5 + 0.5 * Math.sin(v.now / 240 + seed);
    ctx.fillStyle = color;
    for (let i = 0; i < 6; i++) {
      const a = (0.42 + 0.14 * pulse) * (1 - i / 6);
      ctx.globalAlpha = a * 0.55;
      ctx.fillRect(X - 5 * S, Y - (8 + (i + 1) * 10) * S, 10 * S, 10 * S);
      ctx.globalAlpha = a;
      ctx.fillRect(X - 2 * S, Y - (8 + (i + 1) * 10) * S, 4 * S, 10 * S);
    }
    ctx.globalAlpha = 1;
  }

  /** 화면 끝 화살표와 미니맵 (main.ts 가 미니맵에도 같은 것을 넘긴다). 쓰러져 구경하는 동안에는 갈 수 없으니 바닥에만 그린다 */
  marks(curr: Snapshot): readonly Mark[] {
    if (!this.cur || !curr.me.alive) return NONE;
    const left = this.left;
    return rankedSpots(this.cur, curr.view[0], curr.view[1]).map((s, n) => ({
      id: -1 - s.i,
      x: s.x,
      y: s.y,
      rank: s.rank,
      color: SKY,
      icon: (ctx, x, y, S) => drawTicketArt(ctx, s.art, x, y, S),
      // 가장 가까운 자리에만 남은 시간을 (나머지는 그림만)
      ...(n === 0 ? { label: `${left}초` } : {}),
      blink: left <= HURRY,
    }));
  }
}

export function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
}
