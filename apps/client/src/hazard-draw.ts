import type { Snapshot } from '@friday-deploy/shared';
import type { WorldLayer, WorldView } from './layers';

/**
 * 적의 예고 공격을 그린다 (1.2.0). 모양과 때는 서버와 같은 순수 함수로 안다 (shared 의 hazardOf · hazardHits). 판정은 서버가 한다.
 *
 * - 시계: 가장 최근 스냅샷의 틱(WorldView.newest) + 내 캐릭터를 앞서 그린 만큼. 재생 시계(WorldView.tick)로 그리면 왕복 100ms 에서 14px 어긋난다
 * - 그림은 판정보다 HAZARD_PAD 만큼 크게. 채움은 적 아래(ground), 테두리는 모든 것 위(top)
 * - 구역은 한 번만 온다: push 에서 snap.d 를 id 로 기억하고(같은 것이 다시 올 수 있다), snap.zr 에 온 id 는 지운다
 *
 * 뼈대: 부르는 자리만 이어져 있다 (4갈래가 채운다. render.ts 가 하나 만들어 첫 번째 층으로 둔다)
 */
export class HazardView implements WorldLayer {
  /** 지금 화면에 구역이 떠 있는지: 그동안 내 무기 효과와 피해 숫자를 옅게 한다 (render.ts) */
  get showing(): boolean {
    return false;
  }

  push(_snap: Snapshot): void {}

  reset(): void {}

  ground(_v: WorldView): void {}

  top(_v: WorldView): void {}
}
