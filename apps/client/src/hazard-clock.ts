import { TICK_RATE, hazardAngle, hazardOf, type HazardShape, type Snapshot } from '@friday-deploy/shared';

/**
 * 예고 공격의 시계와 장부 (1.2.0). 그리는 것은 hazard-draw.ts, 판정은 서버가 한다.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다: 화면의 시계가 내 캐릭터의 자리와 6px 넘게 어긋나지 않는지까지).
 */

/** 한 프레임의 시계에 드는 것 (render.ts 가 넘긴다) */
export interface ClockFrame {
  /** 내 캐릭터를 입력대로 앞서 그리는 중 (predict.ts) / 그 앞선 시간(초) */
  predicting: boolean;
  lead: number;
  /** 지금 보이는 장면의 틱(소수)과, 받은 것 가운데 가장 최근 스냅샷의 틱 */
  tick: number;
  newest: number;
  /** 월드가 멈춰 있다 */
  paused: boolean;
}

/** 기준이 바뀔 때(멈춤, 쓰러짐) 새 기준으로 옮겨 가는 시간 (초). predict.ts 의 SETTLE 과 같다: 내 자리도 이만큼에 걸쳐 옮겨 간다 */
const SETTLE = 0.1;
/** 이보다 크게(틱) 어긋나면 이어 가지 않고 바로 옮긴다 (새 판, 오래 끊겼다 돌아옴) */
const SNAP = 12;

/**
 * 붉은 자리의 시계 (틱, 소수): 지금 그린 내 자리와 같은 때다.
 * - 움직이는 동안: 가장 최근 틱 + 내 캐릭터를 앞서 그린 만큼. 재생 시계를 쓰면 왕복 100ms 에서 14px 늦다
 * - 월드가 멈춤: 서버가 멈춘 그 틱에 고정
 * - 쓰러짐·관전·(함께 하는 판에서) 창이 뜸: 모든 것을 재생 시계로 그리므로 재생 시계
 */
export class HazardClock {
  private last: number | null = null;
  private mode = '';
  private off = 0;

  reset(): void {
    this.last = null;
    this.mode = '';
    this.off = 0;
  }

  step(f: ClockFrame, dt: number): number {
    const mode = f.predicting ? 'ahead' : f.paused ? 'still' : 'play';
    const target = f.predicting ? f.newest + f.lead * TICK_RATE : f.paused ? f.newest : f.tick;
    if (this.last === null) this.off = 0;
    else if (mode !== this.mode) {
      this.off = this.last + (mode === 'still' ? 0 : dt * TICK_RATE) - target;
      if (Math.abs(this.off) > SNAP) this.off = 0;
    }
    this.mode = mode;
    this.off *= Math.exp(-dt / SETTLE);
    if (Math.abs(this.off) < 0.02) this.off = 0;
    this.last = target + this.off;
    return this.last;
  }
}

/** 기억하고 있는 구역 하나 */
export interface KnownHazard extends HazardShape {
  id: number;
  by: number;
  /** 때리기 시작하는 틱과 끝나는 틱 */
  hitAt: number;
  endAt: number;
  /** 서버가 일찍 치웠다 (시전자가 쓰러짐, 사람에게 맞은 탄): 그때의 화면 시계. 잠깐 흐려지며 사라진다 */
  gone?: number;
  /** 예고와 터짐을 이미 알렸는지 (소리와 파편은 한 번씩) */
  warned?: boolean;
  fired?: boolean;
  /** 그리는 진하기 (0~1): 같은 적이 잇따라 놓은 것 가운데 다음 차례는 흐리다가 앞의 것이 터지면 진해진다 */
  heat: number;
}

/** 다 때린 뒤 터진 자국을 보여 주는 시간 / 일찍 치운 것이 흐려지는 시간 (틱) */
export const AFTER_TICKS = 6;
export const GONE_TICKS = 3;
/** 화면이 그려지지 않는 동안(탭이 가려짐)에도 쌓이지 않게: 스냅샷이 이만큼(틱) 지난 것은 버린다 */
const STALE_TICKS = 60;

/**
 * 받은 구역의 장부. 구역은 한 번만 오므로 판이 바뀌거나 다시 붙을 때(reset) 말고는 잊지 않는다.
 * 끝난 것은 서버의 틱과 화면의 시계가 모두 지난 뒤에 버린다: 멈추면 화면의 시계가 앞선 만큼 되돌아온다
 */
export class HazardBook {
  readonly known = new Map<number, KnownHazard>();
  private newest = 0;
  private clock = 0;

  reset(): void {
    this.known.clear();
    this.newest = this.clock = 0;
  }

  push(s: Snapshot): void {
    // 틱이 거꾸로 가면 새 판이다 (render.ts 의 push 와 같다)
    if (s.tick < this.newest) this.reset();
    this.newest = s.tick;
    for (const row of s.d) {
      const h = hazardOf(row, s.tick);
      if (!h || this.known.has(h.id)) continue;
      this.known.set(h.id, { ...h, hitAt: h.born + h.warn, endAt: h.born + h.warn + h.live, heat: -1 });
    }
    for (const id of s.zr) {
      const h = this.known.get(id);
      if (h) h.gone ??= this.clock;
    }
    for (const [id, h] of this.known) if (h.endAt + STALE_TICKS < s.tick) this.known.delete(id);
  }

  /** 시계를 옮기고, 다 끝난 것을 버린다 */
  at(clock: number): void {
    this.clock = clock;
    for (const [id, h] of this.known) {
      const end = h.endAt + AFTER_TICKS;
      if ((clock > end && this.newest > end) || (h.gone !== undefined && Math.abs(clock - h.gone) > GONE_TICKS)) this.known.delete(id);
    }
  }
}

/** 앞의 것보다 이만큼(틱) 넘게 늦게 터지면 다음 차례다 */
const NEXT_TURN = 6;

/**
 * 지금 피해야 하는 것과 다음 차례를 가린다: 같은 적이 같은 때에 놓았는데 아직 안 터진 앞의 것이 있으면 다음 차례다.
 * 메인프레임의 줄 열 개를 모두 똑같이 진하게 그리면 화면이 통째로 붉어져서 지금 어디가 비었는지 보이지 않는다
 */
export function isNextTurn(h: KnownHazard, all: Iterable<KnownHazard>, clock: number): boolean {
  if (h.by < 0 || clock >= h.hitAt) return false;
  for (const o of all) if (o.by === h.by && o.born === h.born && o.kind === h.kind && o.gone === undefined && clock < o.hitAt && h.hitAt - o.hitAt > NEXT_TURN) return true;
  return false;
}

/** (x, y) 에서 구역의 가장 가까운 곳까지의 대강의 거리 (안이면 0). 소리를 낼지 정하는 데만 쓴다 */
export function hazardGap(h: HazardShape, x: number, y: number): number {
  const d = Math.hypot(x - h.x, y - h.y);
  if (h.kind === 'blast' || h.kind === 'pool') return Math.max(0, d - h.r);
  if (h.kind === 'wave' || h.kind === 'sweep') return Math.max(0, d - h.len);
  const a = hazardAngle(h.a);
  const t = Math.max(0, Math.min(h.len, (x - h.x) * Math.cos(a) + (y - h.y) * Math.sin(a)));
  return Math.max(0, Math.hypot(x - h.x - Math.cos(a) * t, y - h.y - Math.sin(a) * t) - h.r);
}
