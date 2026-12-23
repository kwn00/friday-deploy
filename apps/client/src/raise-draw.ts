import { RAISE_RADIUS, RAISE_STEPS, type Snapshot } from '@friday-deploy/shared';
import { EDGE_RANK } from './edge';
import type { Mark, WorldLayer, WorldView } from './layers';
import { RaiseWatch, canRaise, downText, helpersOf, meUpText, spectateLine, upText } from './raise-watch';
import { circle, drawTicketArt, drawWord } from './ticket-draw';
import type { ToastFn } from './toasts';

/**
 * 쓰러진 동료 살리기의 화면 (1.2.0, 함께 하기): 묘비 위의 차오르는 고리, 이름이 붙은 화살표, 알림, 쓰러진 사람의 안내 한 줄.
 * 새 메시지는 없다: 스냅샷 p 줄의 맨 뒤 칸(게이지 0~7)과 alive 가 바뀌는 것으로 안다 (raise-watch.ts). 판정은 서버가 한다.
 */
export interface RaiseHost {
  toast: ToastFn;
  /** 동료의 이름 (서버가 보낸 이름이라 textContent 와 캔버스에만 쓴다). 모르면 undefined */
  nameOf: (pid: number) => string | undefined;
}

const NONE: readonly Mark[] = [];
const GREEN = '#a6e3a1';
const DARK = '#11111b';
/** 묘비 둘레의 고리 반경 (논리 픽셀) */
const RING = 15;
/** 게이지가 새 칸으로 따라가는 빠르기 (초): 한 칸이 0.4초쯤이라 그보다 조금 짧게 */
const EASE = 0.22;

export class RaiseView implements WorldLayer {
  /** 이번 판에 내가 곁에서 살린 동료의 수 (업적 '코드 리뷰어의 손길'. main.ts 의 noteAchievements 가 읽는다) */
  raises = 0;
  private readonly watch = new RaiseWatch();
  /** 보이는 게이지 (플레이어 id → 0~1) */
  private readonly shown = new Map<number, number>();

  constructor(private readonly host: RaiseHost) {}

  /** 스냅샷을 받을 때마다 (함께 하는 판에서만). 동료가 쓰러졌거나 일어난 것을 알리고 센다. 소리는 sound-cues.ts 가 낸다 */
  snapshot(s: Snapshot, _now: number): void {
    const { nameOf, toast } = this.host;
    for (const n of this.watch.update(s)) {
      // 같은 사람의 새 소식은 옛 소식을 대신한다 (쓰러졌다는 알림이 뜬 채로 벌써 일어났을 수 있다)
      if (n.type === 'down') toast(downText(nameOf(n.pid), s.me.alive && canRaise(s)), 'peer', { key: `raise${n.pid}` });
      else if (n.type === 'up') {
        if (n.mine) this.raises++;
        toast(upText(nameOf(n.pid), n.mine), 'peer', { key: `raise${n.pid}` });
      } else toast(meUpText(n.by.map(nameOf)), 'item', { key: 'raise', pinned: true });
    }
  }

  /**
   * 쓰러져 관전하는 나에게 보일 안내의 둘째 줄: '민지 님이 살리는 중 60%' / '민지 님이 카드 고르는 중 40%' / '동료가 곁에 오면 다시 일어나요'.
   * 일어날 길이 없으면(몸이 없는 관전자, 30분 뒤) 빈 문자열: '이 판이 끝나면 다시 참가해요' 가 보인다 (main.ts)
   */
  spectateText(s: Snapshot): string {
    return spectateLine(s, this.host.nameOf, this.watch.stuck(s.me.id));
  }

  /** 새 판이 시작됐다: 이번 판에 센 것까지 비운다 */
  newRun(): void {
    this.raises = 0;
    this.reset();
  }

  reset(): void {
    this.watch.reset();
    this.shown.clear();
  }

  /** 지금 누가 이 묘비를 살리고 있는지. 곁에 서 있어도 카드를 고르는 중이면 살리는 것이 아니다 (다른 동료가 와야 한다는 것이 보이게) */
  private raising(s: Snapshot, grave: Snapshot['p'][number]): boolean {
    return helpersOf(s, grave).length > 0 && !this.watch.stuck(grave[0]);
  }

  /** 바닥: 어디에 서면 되는지 (점선 원). 누가 살리고 있으면 진해진다 */
  ground(v: WorldView): void {
    if (!canRaise(v.curr)) return;
    const { ctx, S } = v;
    for (const p of v.curr.p) {
      if (p[4] || !this.inView(v, p[1], p[2])) continue;
      const X = v.sx(p[1]);
      const Y = v.sy(p[2]);
      const on = this.raising(v.curr, p);
      ctx.save();
      ctx.fillStyle = ctx.strokeStyle = GREEN;
      circle(ctx, X, Y, RAISE_RADIUS * S);
      ctx.globalAlpha = on ? 0.16 : 0.09;
      ctx.fill();
      ctx.globalAlpha = on ? 1 : 0.7;
      ctx.lineWidth = S;
      const unit = (Math.PI * 2 * RAISE_RADIUS * S) / 36;
      ctx.setLineDash([unit / 2, unit / 2]);
      ctx.stroke();
      ctx.restore();
    }
  }

  /** 묘비를 두른 고리: 위에서부터 시계 방향으로 차오른다. 적과 무기 효과 위에 */
  over(v: WorldView): void {
    if (!canRaise(v.curr)) return;
    const { ctx, S } = v;
    for (const p of v.curr.p) {
      if (p[4]) {
        this.shown.delete(p[0]);
        continue;
      }
      const was = this.shown.get(p[0]) ?? 0;
      const k = was + (p[13] / RAISE_STEPS - was) * (1 - Math.exp(-v.dt / EASE));
      this.shown.set(p[0], k);
      if (!this.inView(v, p[1], p[2])) continue;
      const X = v.sx(p[1]);
      const Y = v.sy(p[2]);
      ctx.save();
      ctx.strokeStyle = DARK;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 5 * S;
      circle(ctx, X, Y, RING * S);
      ctx.stroke();
      ctx.strokeStyle = GREEN;
      // 아무도 없을 때는 숨 쉬듯 밝아져 '여기로 와요' 라고 한다. 차는 동안에는 가라앉아 차오르는 고리가 돋보인다
      ctx.globalAlpha = k > 0.01 ? 0.35 : v.calm ? 0.8 : 0.7 + 0.3 * Math.sin(v.now / 220);
      ctx.lineWidth = (k > 0.01 ? 1 : 2) * S;
      circle(ctx, X, Y, RING * S);
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (k > 0.01) {
        ctx.lineWidth = 3 * S;
        ctx.beginPath();
        ctx.arc(X, Y, RING * S, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, k));
        ctx.stroke();
      }
      if (p[13] > 0 && this.raising(v.curr, p)) drawWord(ctx, '재시작 중…', GREEN, X, Y + (RING + 4) * S, S);
      ctx.restore();
    }
  }

  private inView(v: WorldView, x: number, y: number): boolean {
    return Math.abs(x - v.cx) <= v.viewW + RAISE_RADIUS && Math.abs(y - v.cy) <= v.viewH + RAISE_RADIUS;
  }

  /** 이름이 붙은 화살표와 미니맵의 묘비. 나도 쓰러져 있으면 갈 수 없으니 띄우지 않는다 */
  marks(curr: Snapshot): readonly Mark[] {
    if (!curr.me.alive || !canRaise(curr)) return NONE;
    const out: Mark[] = [];
    for (const p of curr.p) {
      if (p[4] || p[0] === curr.me.id) continue;
      const label = this.host.nameOf(p[0]);
      out.push({ id: -100 - p[0], x: p[1], y: p[2], rank: EDGE_RANK.mate, color: GREEN, icon: (ctx, x, y, S) => drawTicketArt(ctx, 'grave', x, y, S), ...(label ? { label } : {}) });
    }
    return out;
  }
}
