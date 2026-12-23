import type { Snapshot } from '@friday-deploy/shared';
import type { EndFacts, EndScene, SceneStage } from './end-scene';
import type { WorldLayer, WorldView } from './layers';
import type { Renderer } from './render';
import type { SfxId } from './sounds';
import type { ToastFn } from './toasts';

/**
 * 끝으로 가는 화면 (1.2.0): 25분부터 바닥이 새벽빛으로 물들고, 29:50 부터 큰 숫자를 세고, 30:00 에 버그가 가까운 것부터 차례로 터진다.
 * 모두 시간과 스냅샷으로 안다 (서버가 따로 알려 주지 않는다). 시간표는 순수 함수로 떼어 테스트한다.
 *
 * 뼈대: 부르는 자리만 이어져 있다 (4갈래가 채운다)
 */
export interface FinaleHost {
  /** 가운데 위의 큰 숫자 (index.html 의 #finale-count)와 띠 (#hud-banner. boss-card.ts 와 같이 쓴다). 처음에는 hidden 이다 */
  count: HTMLElement;
  banner: HTMLElement;
  toast: ToastFn;
  /** 'countdown' */
  play: (id: SfxId) => void;
  /** 못 이긴 판의 30:00 에 화면을 흔들고 파편을 낼 때 (render.ts) */
  renderer: Renderer;
}

export class FinaleView implements WorldLayer {
  constructor(private readonly host: FinaleHost) {}

  /** 스냅샷을 받을 때마다 */
  snapshot(_s: Snapshot, _now: number): void {}

  /** 프레임마다 (숫자 세기) */
  frame(_now: number): void {}

  /** 새벽빛은 바닥 바로 위에 */
  floor(_v: WorldView): void {}

  reset(): void {}
}

/** 이긴 판이 끝나는 장면 (4.5초). 못 이긴 판의 30:00 은 판이 이어지므로 FinaleView 가 그린다 */
export function winScene(_f: EndFacts, _stage: SceneStage): EndScene | null {
  return null;
}
