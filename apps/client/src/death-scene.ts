import type { EndFacts, EndScene, SceneStage } from './end-scene';

/**
 * 쓰러지는 장면 (1.2.0): 90ms 멈춤 → 확대와 흑백 → 나를 쓰러뜨린 버그에 동그라미 → 스택 추적 네 줄. 1.5초.
 * 30분을 넘긴 판(f.cleared)은 회색이 아니라 흰 빛으로 1초, '출근했습니다'.
 *
 * 뼈대: 장면이 없다 (4갈래가 채운다)
 */
export function deathScene(_f: EndFacts, _stage: SceneStage): EndScene | null {
  return null;
}
