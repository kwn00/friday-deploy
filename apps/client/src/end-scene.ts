import type { Snapshot } from '@friday-deploy/shared';
import type { Sound } from './audio';
import { deathScene } from './death-scene';
import { winScene } from './finale-scene';
import type { Renderer } from './render';

/**
 * 판이 끝난 순간부터 결과 창이 뜨기까지의 장면 (1.2.0). 언제 틀고, 도는 동안 무엇을 미루는지는 main.ts 의 endRun 이 맡는다:
 * 혼자 하는 판은 곧 연결이 닫히고 함께 하는 판은 바로 대기실 소식이 오는데, 모두 장면이 끝난 뒤에 처리한다.
 * 그래서 장면은 그리기만 하면 된다.
 */
export interface EndScene {
  /** 프레임마다 (월드를 그린 뒤). 다 끝났으면 true */
  frame(now: number, dt: number): boolean;
  /** 화면을 눌렀거나 키를 눌렀다. 넘겨도 되면 true (장면이 시작되고 0.3초 뒤부터) */
  skip(now: number): boolean;
  /** 치운다: 바꿔 둔 것(CSS, 빈 영역의 내용)을 되돌린다. 도중에 나갈 때도 부른다 */
  stop(): void;
}

/** 장면이 그리는 곳 */
export interface SceneStage {
  canvas: HTMLCanvasElement;
  /** 화면 전체를 덮는 빈 영역 (index.html 의 #end-scene). 쓰는 동안 hidden 을 떼고, stop 에서 비우고 숨긴다. 누르기는 통과한다 */
  overlay: HTMLElement;
  renderer: Renderer;
  sound: Sound;
  /** 동작 줄이기 */
  calm: boolean;
}

/** 무엇으로 끝났는지 */
export interface EndFacts {
  // 이 사실이 오는 것은 이긴 판이거나, 내가 마지막으로 쓰러진 판뿐이다 (함께 하는 판에서 먼저 쓰러져 구경하던 사람은 장면 없이 결과로: main.ts)
  /** 전면 장애를 이기고 30:00 에 끝났다 / 30분을 넘겼다 (월요일 아침에 쓰러졌다) */
  won: boolean;
  cleared: boolean;
  /** 마지막으로 받은 스냅샷 (쓰러진 자리, 옆의 적). 쓰러진 틱의 것이라 me.alive 는 false 이고 hp 는 0 이다. 이긴 판은 29:59 의 장면이다 */
  last: Snapshot;
  /** over 에 실려 온 회고의 killer (모양은 확인하지 않은 것이다: 번호의 범위를 보고 쓴다) */
  killer: unknown;
  /** 그 순간의 화면 시계(ms) */
  now: number;
}

/** 틀 장면. 없으면 null: 결과 창이 바로 뜬다. 배포로 끝난 판, 다시 붙어서 받은 결과, 관전만 했거나 먼저 쓰러져 있던 판에는 main.ts 가 부르지 않는다 */
export function endSceneFor(f: EndFacts, stage: SceneStage): EndScene | null {
  return f.won ? winScene(f, stage) : deathScene(f, stage);
}
