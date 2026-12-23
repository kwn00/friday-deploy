import { HAZARD_PAD, POOL_EVERY, WAVE_GAP, hazardAngle, type HazardShape, type Snapshot } from '@friday-deploy/shared';
import { AFTER_TICKS, GONE_TICKS, HazardBook, HazardClock, hazardGap, isNextTurn, type ClockFrame, type KnownHazard } from './hazard-clock';
import type { WorldLayer, WorldView } from './layers';
import type { SfxId } from './sounds';

/**
 * 적의 예고 공격을 그린다 (1.2.0). 모양과 때는 서버와 같은 순수 함수로 안다 (shared 의 hazardOf · hazardHits). 판정은 서버가 한다.
 * 시계와 장부는 hazard-clock.ts.
 *
 * 읽는 법은 하나다: 붉은 테두리 안이 위험하고, 안쪽이 차오르다 끝까지 차면 터진다.
 * - 이 붉은색(RED)은 적의 공격에만 쓴다. 내 무기와 장식은 다른 색이다
 * - 그림은 판정보다 HAZARD_PAD 만큼 크게. 채움은 적 아래(ground), 테두리와 차오르는 앞선은 모든 것 위(top): 버그 떼에 덮여도 자리와 때가 보이게
 * - 동작 줄이기: 파편과 떨림, 흐르는 무늬 없이 테두리와 채움만
 */
export const RED = '#ff2e4d';
const WHITE = '#ffffff';

const TAU = Math.PI * 2;

/** 그리는 데 필요한 화면의 도구 (render.ts 가 넘긴다) */
export interface HazardHost {
  cue: (id: SfxId) => void;
  burst: (x: number, y: number, n: number, speed: number, colors: [string, string]) => void;
}

/** 소리를 내는 거리 (월드 단위): 내 가까이에 생긴 것, 내 가까이에서 터진 것 */
const WARN_NEAR = 60;
const HIT_NEAR = 110;
/** 터지기 직전에 테두리가 희게 번쩍이는 시간 (틱) */
const LAST_TICKS = 3;
/** 돌진의 화살 무늬 사이 (월드 단위) */
const CHEVRON = 26;
/** 다음 차례의 진하기와, 진해지는 데 걸리는 시간(초) */
const NEXT_HEAT = 0.34;
const HEAT_SECONDS = 0.1;
/** 조준선의 길이 (월드 단위) */
const AIM = 130;

/** 예고의 채움: 아직 안 찬 곳과 찬 곳. 겹쳐 칠하지 않고 나눠 칠한다 (넓은 띠가 열 개 겹치면 칠하는 넓이가 곧 프레임이다) */
const BASE_FILL = 0.2;
const FULL_FILL = 0.47;

/** 화면에 걸칠 수 있는 가장 먼 거리 */
const reachOf = (h: HazardShape): number => h.r + h.len + HAZARD_PAD + 8;

export class HazardView implements WorldLayer {
  private readonly book = new HazardBook();
  private readonly timer = new HazardClock();
  private clock = 0;
  /** 이번 프레임에 화면에 걸친 것 */
  private seen: KnownHazard[] = [];
  /** 시전하는 적의 id → 준비한 정도 (0~1) */
  private casters = new Map<number, number>();
  /** 화면이 느리다: 화살 무늬와 떠오르는 조각 없이 (render.ts 가 정한다. 자리와 때는 그대로 보인다) */
  plain = false;

  constructor(private readonly host: HazardHost) {}

  /** 지금 화면에 구역이 떠 있는지: 그동안 내 무기 효과와 피해 숫자를 옅게 한다 (render.ts) */
  get showing(): boolean {
    return this.seen.length > 0;
  }

  /** 지금 화면의 시계 (틱). 어긋남을 재는 데 쓴다 */
  get time(): number {
    return this.clock;
  }

  push(snap: Snapshot): void {
    this.book.push(snap);
  }

  reset(): void {
    this.book.reset();
    this.timer.reset();
    this.seen = [];
    this.casters.clear();
  }

  /** 프레임마다 그리기 전에 한 번: 시계를 맞추고, 화면에 걸친 것과 시전하는 적을 고른다 (cx, cy: 화면 가운데 = 내 자리) */
  sync(f: ClockFrame, dt: number, cx: number, cy: number, viewW: number, viewH: number): void {
    this.clock = this.timer.step(f, dt);
    this.book.at(this.clock);
    this.seen = [];
    this.casters.clear();
    for (const h of this.book.known.values()) {
      // 앞서 온 구역(생긴 틱이 화면의 시계보다 뒤)은 아직 보이지 않는다
      if (this.clock < h.born - 1) continue;
      if (h.by >= 0 && h.gone === undefined && this.clock < (h.kind === 'sweep' ? h.endAt : h.hitAt)) {
        const k = Math.min(1, (this.clock - h.born) / Math.max(1, h.warn));
        this.casters.set(h.by, Math.max(this.casters.get(h.by) ?? 0, k));
      }
      const reach = reachOf(h);
      if (Math.abs(h.x - cx) > viewW + reach || Math.abs(h.y - cy) > viewH + reach) continue;
      const heat = isNextTurn(h, this.book.known.values(), this.clock) ? NEXT_HEAT : 1;
      h.heat = h.heat < 0 ? heat : h.heat + (heat - h.heat) * Math.min(1, dt / HEAT_SECONDS);
      this.seen.push(h);
      this.announce(h, cx, cy);
    }
  }

  /** 이 적이 공격을 준비하는 정도 (0~1). 아니면 null */
  casting(id: number): number | null {
    return this.casters.get(id) ?? null;
  }

  /**
   * 돌진하는 적의 자리. 적은 재생 시계로 그리고 붉은 띠는 앞선 시계로 그리므로, 그대로 두면 몸이 띠보다 늦게 지나간다:
   * 돌진하는 동안에는 몸도 띠의 시계로 옮긴다 (돌진 앞뒤로는 서 있으므로 이어질 때 튀지 않는다). tick: 재생 시계
   */
  dash(id: number, tick: number): [number, number] | null {
    for (const h of this.book.known.values()) {
      if (h.by !== id || h.kind !== 'lane' || this.clock < h.hitAt - 1 || tick > h.endAt + 1 || h.gone !== undefined) continue;
      const a = hazardAngle(h.a);
      // 서버는 때리기 시작한 틱에 이미 한 걸음 나가 있다 (hazards.ts 의 think)
      const d = h.len * Math.min(1, (this.clock - h.hitAt + 1) / h.live);
      return [h.x + Math.cos(a) * d, h.y + Math.sin(a) * d];
    }
    return null;
  }

  /** 소리와 파편은 한 번씩 */
  private announce(h: KnownHazard, cx: number, cy: number): void {
    if (h.gone !== undefined) return;
    if (!h.warned) {
      h.warned = true;
      if (this.clock < h.hitAt && hazardGap(h, cx, cy) < WARN_NEAR) this.host.cue('hazardWarn');
    }
    if (h.fired || this.clock < h.hitAt) return;
    h.fired = true;
    if (this.clock > h.hitAt + 4) return; // 늦게 온 것 (걸어 들어왔다): 터진 순간은 이미 지났다
    if (h.kind !== 'ball' && hazardGap(h, cx, cy) < HIT_NEAR) this.host.cue('hazardHit');
    if (h.kind === 'blast') this.host.burst(h.x, h.y, Math.min(14, 4 + Math.round(h.r / 5)), h.r * 2.4, [RED, WHITE]);
  }

  ground(v: WorldView): void {
    for (const h of this.seen) this.fill(h, v);
    v.ctx.globalAlpha = 1;
    v.ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  top(v: WorldView): void {
    for (const h of this.seen) this.line(h, v);
    v.ctx.globalAlpha = 1;
    v.ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  /** 진하기: 다음 차례는 흐리게, 일찍 치운 것은 흐려지며 사라진다 */
  private fade(h: KnownHazard): number {
    return Math.max(0, h.heat) * (h.gone === undefined ? 1 : Math.max(0, 1 - Math.abs(this.clock - h.gone) / GONE_TICKS));
  }

  /** 차오른 정도 (0~1) */
  private charge(h: KnownHazard): number {
    return Math.max(0, Math.min(1, (this.clock - h.born) / Math.max(1, h.warn)));
  }

  /** 캡슐 모양 (돌진과 광선): x 축을 따라 0 에서 L 까지, 폭의 반이 W. 판정이 양 끝에서 둥글게 나온 모양 그대로다 */
  private capsule(ctx: CanvasRenderingContext2D, L: number, W: number, from = 0): void {
    ctx.beginPath();
    ctx.moveTo(from, -W);
    ctx.lineTo(L, -W);
    ctx.arc(L, 0, W, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(from, W);
    ctx.arc(from, 0, W, Math.PI / 2, -Math.PI / 2);
    ctx.closePath();
  }

  private disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0, r), 0, TAU);
  }

  /** 차오르는 원: 찬 안쪽은 진하게, 아직 안 찬 바깥 고리는 옅게 */
  private fillingDisc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, k: number, f: number): void {
    ctx.globalAlpha = BASE_FILL * f;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.arc(x, y, r * k, 0, TAU, true);
    ctx.fill();
    ctx.globalAlpha = FULL_FILL * f;
    this.disc(ctx, x, y, r * k);
    ctx.fill();
  }

  /** 차오르는 띠: 시작한 쪽부터 진해진다 (앞선은 곧은 줄이다) */
  private fillingCapsule(ctx: CanvasRenderingContext2D, L: number, W: number, k: number, f: number): void {
    const at = L * k;
    ctx.globalAlpha = FULL_FILL * f;
    ctx.beginPath();
    ctx.moveTo(at, -W);
    ctx.lineTo(at, W);
    ctx.lineTo(0, W);
    ctx.arc(0, 0, W, Math.PI / 2, -Math.PI / 2);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = BASE_FILL * f;
    ctx.beginPath();
    ctx.moveTo(at, W);
    ctx.lineTo(at, -W);
    ctx.lineTo(L, -W);
    ctx.arc(L, 0, W, -Math.PI / 2, Math.PI / 2);
    ctx.closePath();
    ctx.fill();
  }

  /** 광선이 지금 향한 각도. 판정은 틱 k 에 (k + 1) / live 만큼 돈 자리를 본다 */
  private sweepAngle(h: KnownHazard): number {
    const k = Math.max(0, Math.min(1, (this.clock - h.hitAt + 1) / h.live));
    return hazardAngle(h.a) + (h.ex / 128) * Math.PI * (this.clock < h.hitAt ? 0 : k);
  }

  /** 물결의 가운데 반지름과 두께의 반 (월드 단위): 틱 k 의 판정은 [step × k - r, step × (k + 1) + r] 을 덮는다 */
  private front(h: KnownHazard): [number, number] {
    const step = h.len / h.live;
    return [step * (Math.max(0, this.clock - h.hitAt) + 0.5), h.r + step / 2 + HAZARD_PAD];
  }

  /** 물결에서 위험한 토막들 (빈틈을 뺀 각도) */
  private arcs(h: KnownHazard): [number, number][] {
    if (h.ex <= 0) return [[0, TAU]];
    const a = hazardAngle(h.a);
    return Array.from({ length: h.ex }, (_, i): [number, number] => [a + (i / h.ex) * TAU + WAVE_GAP, a + ((i + 1) / h.ex) * TAU - WAVE_GAP]);
  }

  private fill(h: KnownHazard, v: WorldView): void {
    const { ctx, S } = v;
    const X = v.sx(h.x);
    const Y = v.sy(h.y);
    const R = (h.r + HAZARD_PAD) * S;
    const L = h.len * S;
    const t = this.clock - h.hitAt;
    const f = this.fade(h);
    const k = this.charge(h);
    const after = 1 - Math.max(0, this.clock - h.endAt) / AFTER_TICKS;
    ctx.fillStyle = RED;
    switch (h.kind) {
      case 'blast':
        if (t >= 0) {
          // 터졌다: 가득 찬 붉은 원이 빠르게 옅어진다
          ctx.globalAlpha = 0.75 * f * Math.max(0, 1 - t / AFTER_TICKS) ** 2;
          this.disc(ctx, X, Y, R);
          ctx.fill();
          return;
        }
        this.fillingDisc(ctx, X, Y, R, k, f);
        return;
      case 'pool': {
        const hot = t >= 0;
        // 때리는 순간마다 진해졌다가 옅어진다
        const beat = hot && t < h.live ? 1 - (t % POOL_EVERY) / POOL_EVERY : 0;
        if (!hot) {
          this.fillingDisc(ctx, X, Y, R, k, f);
          return;
        }
        ctx.globalAlpha = (v.calm ? 0.42 : 0.3 + 0.3 * beat) * Math.min(1, after) * f;
        this.disc(ctx, X, Y, R);
        ctx.fill();
        if (t < h.live && !this.plain) {
          // 안에서 떠오르는 깨진 조각들 (밟으면 안 되는 바닥)
          ctx.fillStyle = WHITE;
          for (let i = 0; i < 4; i++) {
            const a = h.id * 2.1 + i * 1.7;
            const up = v.calm ? 0.5 : (v.now / 800 + i * 0.27 + h.id * 0.31) % 1;
            ctx.globalAlpha = 0.6 * f * (1 - up);
            ctx.fillRect(X + Math.round(Math.cos(a) * R * 0.6), Y + Math.round((0.45 - up * 0.9) * R), (i & 1 ? 2 : 1) * S, S);
          }
        }
        return;
      }
      case 'lane': {
        const a = hazardAngle(h.a);
        this.turn(ctx, a, X, Y);
        if (t >= 0) {
          ctx.globalAlpha = 0.3 * f * Math.max(0, after);
          this.capsule(ctx, L, R);
          ctx.fill();
          // 앞에서부터 훑고 지나가는 밝은 토막과 그 뒤의 꼬리
          const head = Math.min(1, (t + 1) / h.live) * L;
          const tail = Math.max(0, head - L * 0.55);
          ctx.globalAlpha = 0.75 * f * Math.max(0, after);
          this.capsule(ctx, head, R, tail);
          ctx.fill();
          return;
        }
        this.fillingCapsule(ctx, L, R, k, f);
        // 어느 쪽으로 지나가는지: 화살 무늬가 흐른다
        if (h.r >= 7 && !this.plain) {
          const gap = CHEVRON * S;
          const w = R * 0.5;
          const move = v.calm ? 0.5 : (v.now / 500) % 1;
          ctx.strokeStyle = RED;
          ctx.lineWidth = 2 * S;
          ctx.globalAlpha = 0.65 * f;
          ctx.beginPath();
          for (let x = gap * move; x < L; x += gap) {
            ctx.moveTo(x - w * 0.6, -w);
            ctx.lineTo(x, 0);
            ctx.lineTo(x - w * 0.6, w);
          }
          ctx.stroke();
        }
        return;
      }
      case 'wave': {
        // 물결이 지나갈 부채꼴을 옅게 깐다: 비어 있는 길로 서 있으면 맞지 않는다
        const [mid, half] = this.front(h);
        const out = (h.len + h.r + HAZARD_PAD) * S;
        const inner = t < 0 ? 0 : Math.min(out, Math.max(0, mid - half) * S);
        if (t < h.live) {
          ctx.globalAlpha = (0.08 + 0.08 * k) * f;
          ctx.beginPath();
          for (const [from, to] of this.arcs(h)) {
            ctx.moveTo(X + Math.cos(from) * inner, Y + Math.sin(from) * inner);
            ctx.arc(X, Y, out, from, to);
            ctx.arc(X, Y, inner, to, from, true);
            ctx.closePath();
          }
          ctx.fill();
        }
        if (t < 0 || t >= h.live) return;
        ctx.globalAlpha = 0.6 * f;
        ctx.strokeStyle = RED;
        ctx.lineWidth = half * 2 * S;
        ctx.beginPath();
        for (const [from, to] of this.arcs(h)) {
          ctx.moveTo(X + Math.cos(from) * mid * S, Y + Math.sin(from) * mid * S);
          ctx.arc(X, Y, mid * S, from, to);
        }
        ctx.stroke();
        return;
      }
      case 'sweep': {
        const b = this.sweepAngle(h);
        const live = t >= 0 && t < h.live;
        if (t < h.live) {
          // 이제 곧 지나갈 쪽을 옅게: 어느 쪽으로 도는지 보인다
          const ahead = Math.sign(h.ex) * Math.min(0.7, live ? Math.abs((h.ex / 128) * Math.PI) * (1 - (t + 1) / h.live) : 0.7);
          ctx.globalAlpha = 0.13 * f;
          ctx.beginPath();
          ctx.moveTo(X, Y);
          ctx.arc(X, Y, L + R, b, b + ahead, ahead < 0);
          ctx.closePath();
          ctx.fill();
        }
        this.turn(ctx, b, X, Y);
        if (t < 0) {
          this.fillingCapsule(ctx, L, R, k, f);
          return;
        }
        ctx.globalAlpha = 0.6 * (live ? 1 : Math.max(0, after)) * f;
        this.capsule(ctx, L, R);
        ctx.fill();
        return;
      }
      case 'ball':
        return; // 탄은 모든 것 위에만 그린다 (line)
    }
  }

  /** 테두리 한 겹: 붉은 두 칸, 그 바깥에 흰 한 칸 (논리 픽셀). path(d): 그림의 끝에서 d(기기 픽셀)만큼 바깥의 길 */
  private rim(ctx: CanvasRenderingContext2D, S: number, alpha: number, path: (d: number) => void, hot = false): void {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = hot ? WHITE : RED;
    ctx.lineWidth = 2 * S;
    path(-S);
    ctx.stroke();
    ctx.globalAlpha = alpha * 0.85;
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = S;
    path(S / 2);
    ctx.stroke();
  }

  /** (X, Y) 를 원점으로 a 만큼 돌린다. 똑바른 세로·가로는 어림 오차 없이 정확히 돌린다: 그래야 브라우저가 네모를 번짐 없이 빠르게 칠한다 */
  private turn(ctx: CanvasRenderingContext2D, a: number, X: number, Y: number): void {
    const snap = (v: number): number => (Math.abs(v) < 1e-9 ? 0 : v);
    const c = snap(Math.cos(a));
    const s = snap(Math.sin(a));
    ctx.setTransform(c, s, -s, c, X, Y);
  }

  /** 띠의 테두리: 긴 옆은 네모로, 둥근 양 끝만 선으로 (긴 띠를 통째로 선으로 그으면 채우는 것보다 비싸다) */
  private rimCapsule(ctx: CanvasRenderingContext2D, L: number, W: number, S: number, alpha: number, hot: boolean): void {
    for (const [color, d, w, k] of [[hot ? WHITE : RED, -S, 2 * S, 1], [WHITE, S / 2, S, 0.85]] as const) {
      const r = W + d;
      ctx.globalAlpha = alpha * k;
      ctx.fillStyle = color;
      ctx.fillRect(0, -r - w / 2, L, w);
      ctx.fillRect(0, r - w / 2, L, w);
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.arc(L, 0, r, -Math.PI / 2, Math.PI / 2);
      ctx.moveTo(0, r);
      ctx.arc(0, 0, r, Math.PI / 2, -Math.PI / 2);
      ctx.stroke();
    }
  }

  private line(h: KnownHazard, v: WorldView): void {
    const { ctx, S } = v;
    const X = v.sx(h.x);
    const Y = v.sy(h.y);
    const R = (h.r + HAZARD_PAD) * S;
    const L = h.len * S;
    const t = this.clock - h.hitAt;
    const f = this.fade(h);
    const k = this.charge(h);
    /** 터지기 직전 (동작 줄이기에서는 번쩍이지 않는다) */
    const hot = !v.calm && t >= -LAST_TICKS && t < 0;
    const after = Math.max(0, 1 - Math.max(0, this.clock - h.endAt) / AFTER_TICKS);
    switch (h.kind) {
      case 'blast': {
        const grow = t < 0 || v.calm ? 0 : t * 1.2 * S;
        this.rim(ctx, S, f * (t < 0 ? 1 : after), (d) => this.disc(ctx, X, Y, R + grow + d), hot);
        if (t < 0) this.chargeRing(ctx, X, Y, R * k, S, f);
        return;
      }
      case 'pool':
        this.rim(ctx, S, f * after, (d) => this.disc(ctx, X, Y, R + d), hot);
        if (t < 0) this.chargeRing(ctx, X, Y, R * k, S, f);
        return;
      case 'lane': {
        const a = hazardAngle(h.a);
        this.turn(ctx, a, X, Y);
        this.rimCapsule(ctx, L, R, S, f * after, hot);
        if (t < 0) {
          // 차오르는 앞선
          ctx.globalAlpha = 0.9 * f;
          ctx.fillStyle = WHITE;
          ctx.fillRect(L * k - S / 2, -R + 2 * S, S, 2 * R - 4 * S);
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        return;
      }
      case 'wave': {
        const [mid, half] = this.front(h);
        if (t >= h.live) return;
        // 예고하는 동안에는 가운데에서 떨며 부푸는 고리, 터지면 퍼지는 물결의 앞과 뒤
        const at = t < 0 ? (12 + 8 * k) * S : mid * S;
        const w = t < 0 ? 3 * S : half * S;
        for (const [from, to] of this.arcs(h)) {
          ctx.beginPath();
          ctx.arc(X, Y, at + w, from, to);
          ctx.arc(X, Y, Math.max(0, at - w), to, from, true);
          ctx.closePath();
          ctx.globalAlpha = f;
          ctx.strokeStyle = WHITE;
          ctx.lineWidth = 3 * S;
          ctx.stroke();
          ctx.strokeStyle = RED;
          ctx.lineWidth = 2 * S;
          ctx.stroke();
        }
        return;
      }
      case 'sweep': {
        const b = this.sweepAngle(h);
        this.turn(ctx, b, X, Y);
        this.rimCapsule(ctx, L, R, S, f * after, hot);
        if (t >= 0 && t < h.live) {
          // 광선의 흰 심
          ctx.globalAlpha = 0.9 * f;
          ctx.fillStyle = WHITE;
          ctx.fillRect(0, -S, L, 2 * S);
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        return;
      }
      case 'ball':
        this.ball(h, v, X, Y, R, t, k, f);
        return;
    }
  }

  /** 차오르는 앞선: 적에 덮여도 언제 터지는지 보이게 가는 흰 고리로 */
  private chargeRing(ctx: CanvasRenderingContext2D, X: number, Y: number, r: number, S: number, f: number): void {
    if (r < 2 * S) return;
    ctx.globalAlpha = 0.55 * f;
    ctx.strokeStyle = WHITE;
    ctx.lineWidth = S;
    this.disc(ctx, X, Y, r - S);
    ctx.stroke();
  }

  /** 탄: 쏘기 전에는 조준선과 부푸는 알, 쏜 뒤에는 꼬리를 끄는 붉은 알 */
  private ball(h: KnownHazard, v: WorldView, X: number, Y: number, R: number, t: number, k: number, f: number): void {
    const { ctx, S } = v;
    const a = hazardAngle(h.a);
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    if (t < 0) {
      const from = R;
      const to = Math.min(AIM, h.len) * S;
      ctx.globalAlpha = (0.35 + 0.45 * k) * f;
      ctx.strokeStyle = RED;
      ctx.lineWidth = S;
      ctx.setLineDash([4 * S, 3 * S]);
      ctx.beginPath();
      ctx.moveTo(X + ux * from, Y + uy * from);
      ctx.lineTo(X + ux * to, Y + uy * to);
      ctx.stroke();
      ctx.setLineDash([]);
      this.orb(ctx, X, Y, R * (0.35 + 0.65 * k), S, f);
      return;
    }
    if (t >= h.live) return;
    // 판정은 한 틱에 지나간 토막이다: 그 가운데에 그린다
    const d = Math.min(h.len, (h.len / h.live) * (t + 0.5)) * S;
    const x = X + ux * d;
    const y = Y + uy * d;
    if (!v.calm) {
      const back = Math.min(d, 13 * S);
      ctx.globalAlpha = 0.4 * f;
      ctx.strokeStyle = RED;
      ctx.lineCap = 'round';
      ctx.lineWidth = R * 1.1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - ux * back, y - uy * back);
      ctx.stroke();
      ctx.lineCap = 'butt';
    }
    this.orb(ctx, x, y, R, S, f);
  }

  private orb(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, S: number, f: number): void {
    ctx.globalAlpha = f;
    ctx.fillStyle = WHITE;
    this.disc(ctx, x, y, r + S * 0.5);
    ctx.fill();
    ctx.fillStyle = RED;
    this.disc(ctx, x, y, r - S * 0.5);
    ctx.fill();
    ctx.fillStyle = WHITE;
    this.disc(ctx, x - r * 0.25, y - r * 0.25, r * 0.28);
    ctx.fill();
  }
}
