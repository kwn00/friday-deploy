/**
 * 쓰러진 동료 살리기에서 화면이 말할 것 (1.2.0, 함께 하기): 스냅샷을 앞 장과 견주어 누가 쓰러지고 일어났는지, 살리는 사람이 누구인지 고른다.
 * 서버가 따로 알려 주지 않는다: 이미 받는 자리(p 줄)와 게이지로 안다. 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다)
 */
import { RAISE_RADIUS, RAISE_STEPS, STAGE_TIME, type Snapshot } from '@friday-deploy/shared';

/** 자리는 0.1px 로 반올림되어 온다 */
const REACH = RAISE_RADIUS + 0.2;
type Row = Snapshot['p'][number];

export type RaiseNews =
  /** 동료가 쓰러졌다 */
  | { type: 'down'; pid: number }
  /** 동료가 일어났다. mine: 내가 곁에 있었다 */
  | { type: 'up'; pid: number; mine: boolean }
  /** 내가 일어났다. by: 곁에 있던 동료들 */
  | { type: 'me'; by: number[] };

/** 이 묘비 곁에 서 있는 산 사람들 (가까운 순서) */
export function helpersOf(s: Snapshot, grave: Row): number[] {
  const away = (p: Row): number => Math.hypot(p[1] - grave[1], p[2] - grave[2]);
  return s.p
    .filter((p) => p[4] === 1 && p[0] !== grave[0] && away(p) <= REACH)
    .sort((a, b) => away(a) - away(b))
    .map((p) => p[0]);
}

/** 지금 누군가를 살릴 수 있는지: 30분 뒤에는 꺼지고, 서 있는 사람이 하나도 없으면(혼자 하는 판에서 내가 쓰러졌을 때도) 살릴 사람이 없다 */
export const canRaise = (s: Snapshot): boolean => s.time < STAGE_TIME && s.p.some((p) => p[4] === 1);

/** 게이지(0~7)를 화면에 적을 비율로. 서버는 한 칸을 올림해서 보내므로 칸의 가운데 값을 10% 단위로 적는다 (다 차기 전에 100% 라고 하지 않게) */
export const gaugePct = (gauge: number): number => (gauge <= 0 ? 0 : Math.round(((gauge - 0.5) / RAISE_STEPS) * 10) * 10);

export class RaiseWatch {
  /** 앞 장에서 살아 있었는지 (플레이어 id → 1 | 0) */
  private was: Map<number, number> | null = null;
  /** 묘비마다 앞 장의 게이지와 곁에 있던 사람들. stuck: 곁에 사람이 있는데도 줄고 있다 */
  private graves = new Map<number, { gauge: number; near: number[]; stuck: boolean }>();

  reset(): void {
    this.was = null;
    this.graves.clear();
  }

  /**
   * 곁에 사람이 있는데도 게이지가 줄고 있는지. 서버는 강화나 결정을 고르는 사람을 살리는 사람으로 세지 않는데(raise.ts), 고르는 중인지는
   * 스냅샷에 없다: 줄어든 것으로 안다. 다시 오르거나 새 사람이 곁에 오면 풀린다 (게이지 한 칸만큼 늦게 바뀐다)
   */
  stuck(pid: number): boolean {
    return this.graves.get(pid)?.stuck === true;
  }

  private watchGauge(s: Snapshot): void {
    for (const p of s.p) {
      if (p[4]) {
        this.graves.delete(p[0]);
        continue;
      }
      const near = helpersOf(s, p);
      const g = this.graves.get(p[0]);
      const came = near.some((id) => !g?.near.includes(id));
      const stuck = near.length > 0 && !came && g !== undefined && p[13] <= g.gauge && (p[13] < g.gauge || g.stuck);
      this.graves.set(p[0], { gauge: p[13], near, stuck });
    }
  }

  /** 새 스냅샷에서 달라진 것. 첫 장은 기억만 한다 (다시 붙은 사람에게 이미 쓰러져 있던 동료를 새 소식처럼 알리지 않게) */
  update(s: Snapshot): RaiseNews[] {
    this.watchGauge(s);
    const out: RaiseNews[] = [];
    const was = this.was;
    this.was = new Map(s.p.map((p) => [p[0], p[4]]));
    if (!was) return out;
    for (const p of s.p) {
      const before = was.get(p[0]);
      if (before === undefined || before === p[4]) continue;
      if (p[0] === s.me.id) {
        if (p[4]) out.push({ type: 'me', by: helpersOf(s, p) });
      } else if (!p[4]) out.push({ type: 'down', pid: p[0] });
      else out.push({ type: 'up', pid: p[0], mine: s.me.alive && helpersOf(s, p).includes(s.me.id) });
    }
    return out;
  }
}

/** 이름이 없거나 모르면 '동료' (받침이 없는 말이라 조사도 그대로 맞는다) */
const who = (name: string | undefined): string => (name ? `${name} 님` : '동료');

/** 동료가 쓰러졌다. 나도 쓰러져 있거나 30분이 지났으면 살리라고 하지 않는다 */
export const downText = (name: string | undefined, helpable: boolean): string => `💀 ${who(name)}${name ? '이' : '가'} 쓰러졌어요!${helpable ? ' 곁에 서 있으면 살려요' : ''}`;
export const upText = (name: string | undefined, mine: boolean): string => (mine ? `💚 ${who(name)}${name ? '을' : '를'} 살렸어요!` : `💚 ${who(name)}${name ? '이' : '가'} 다시 일어났어요!`);
export const meUpText = (names: readonly (string | undefined)[]): string => (names.length === 0 ? '💚 다시 일어났어요!' : `💚 ${who(names[0])}${names.length > 1 ? ` 외 ${names.length - 1}명이` : names[0] ? '이' : '가'} 살려 줬어요!`);

/**
 * 쓰러진 나에게 보일 안내의 둘째 줄: '민지 님이 살리는 중 60%' / '민지 님이 카드 고르는 중 40%' / '동료가 곁에 오면 다시 일어나요'.
 * stuck: 곁에 사람이 있는데도 게이지가 준다 (RaiseWatch.stuck). 일어날 길이 없으면(몸이 없는 관전자, 30분 뒤) 빈 문자열
 */
export function spectateLine(s: Snapshot, nameOf: (pid: number) => string | undefined, stuck = false): string {
  const me = s.p.find((p) => p[0] === s.me.id);
  if (!me || me[4] || !canRaise(s)) return '';
  const pct = gaugePct(me[13]);
  const by = helpersOf(s, me);
  if (pct === 0 && !stuck) return '동료가 곁에 오면 다시 일어나요';
  if (by.length === 0) return `동료가 곁에 오면 다시 일어나요 (${pct}%)`;
  const name = nameOf(by[0]!);
  return `${who(name)}${by.length > 1 ? ` 외 ${by.length - 1}명이` : name ? '이' : '가'} ${stuck ? '카드 고르는 중' : '살리는 중'}${pct > 0 ? ` ${pct}%` : ''}`;
}
