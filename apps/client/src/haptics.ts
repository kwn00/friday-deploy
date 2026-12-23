import type { Cue } from './sound-cues';
import type { SfxId } from './sounds';

/**
 * 휴대폰의 진동 (1.2.0). 화면의 소리와 같은 순간(Cue)에 부른다. navigator.vibrate 가 없으면(아이폰) 아무 일도 하지 않는다.
 * 켜고 끄는 것은 settings.ts 의 vibrate. 큰 순간에만 짧게: 자주 울리면 손이 저리고 배터리를 쓴다.
 */
type Pattern = readonly number[];

/** 소리마다의 진동 (ms: 울림, 쉼, 울림 …). 여기에 없는 소리는 울리지 않는다 */
const BUZZ: Partial<Record<SfxId, Pattern>> = {
  hurt: [35],
  down: [70, 50, 160],
  revive: [30, 40, 60],
  bossAppear: [50, 70, 50],
  bossKill: [80],
  chest: [25],
  evolve: [20, 40, 20, 40, 90],
  adrStamp: [35],
  outagePhase: [60, 40, 60],
  deploy: [40, 50, 40, 50, 140],
};
/** 맞을 때마다 떨리면 떼 한가운데서는 내내 울린다: 같은 진동은 이만큼 쉰다 (ms) */
const REST_MS = 280;

export const hasVibration = (): boolean => typeof navigator !== 'undefined' && typeof (navigator as { vibrate?: unknown }).vibrate === 'function';

export class Haptics {
  on = true;
  private last = new Map<SfxId, number>();

  cue(cue: Cue): void {
    this.play(cue.id);
  }

  /** 창의 순간들(진화, 도장)은 소리와 함께 여기로 바로 부른다 */
  play(id: SfxId): void {
    const pattern = BUZZ[id];
    const now = performance.now();
    if (!pattern || !this.on || !hasVibration() || document.hidden || now - (this.last.get(id) ?? -Infinity) < REST_MS) return;
    this.last.set(id, now);
    this.buzz(pattern);
  }

  /** 상자의 칸이 멈출 때처럼 소리보다 가볍게 한 번 */
  tick(ms = 12): void {
    if (this.on && hasVibration() && !document.hidden) this.buzz([ms]);
  }

  private buzz(pattern: Pattern): void {
    // 화면을 한 번도 누르지 않았으면 브라우저가 막는다 (경고만 남기고 false): 그때는 부르지 않는다
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    navigator.vibrate([...pattern]);
  }
}
