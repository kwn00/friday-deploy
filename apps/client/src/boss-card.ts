import type { Snapshot, StageId } from '@friday-deploy/shared';
import type { SfxId } from './sounds';
import type { ToastFn } from './toasts';

/**
 * 보스의 예고, 이름표, 아래 가운데의 체력 막대, 해결 띠 (1.2.0). 모두 이미 받는 값(웨이브 표, 스냅샷의 e·b·k)으로 안다.
 *
 * 쓰러뜨렸는지는 스냅샷의 b 에서 사라진 것으로 안다. 다만 멀어져서 빠진 것과 가려야 한다: 보스는 VIEW_RADIUS(420px) 안에 있는 동안 오므로,
 * 마지막 자리가 그보다 넉넉히 안쪽이었으면 쓰러진 것이다 (k 에는 화면 둘레의 것만 있고, git clean 이 지운 보스는 없다).
 * 전면 장애만은 멀리 있어도 늘 온다. 30:00 에는 못 쓰러뜨린 보스도 모두 사라진다
 *
 * 뼈대: 부르는 자리만 이어져 있다 (4갈래가 채운다). 빈 영역은 index.html 의 #boss-edge · #boss-card · #boss-bar · #hud-banner, 최소 모양은 fx.css 에 있다.
 * 문구는 textContent 로만 넣는다
 */
export interface BossCardHost {
  /** 큰 보스가 오기 전에 붉게 두 번 켜지는 화면 가장자리, 가운데 위의 이름표, 아래 가운데의 체력 막대, 띠 ('✅ 해결됨 · 43초'). 처음에는 모두 hidden 이다 */
  edge: HTMLElement;
  card: HTMLElement;
  bar: HTMLElement;
  banner: HTMLElement;
  toast: ToastFn;
  play: (id: SfxId) => void;
}

export class BossCard {
  constructor(private readonly host: BossCardHost) {}

  /** 스냅샷을 받을 때마다 */
  snapshot(_s: Snapshot, _stage: StageId, _now: number): void {}

  /** 프레임마다. covered: 창(선택지·상자·메뉴)이 화면을 덮고 있다: 이름표는 닫힌 뒤에 보여 준다 */
  frame(_now: number, _covered: boolean): void {}

  /** 새 판, 판의 끝, 나감: 모두 숨기고 잊는다 */
  reset(): void {}
}
