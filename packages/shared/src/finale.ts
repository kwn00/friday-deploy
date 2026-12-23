/**
 * 최종 보스 '전면 장애'와 30:00 의 두 갈래 (1.2.0). 28:00 에 나타나 단계마다 다르게 때리고, 이기면 30:00 에 이긴 채로 판이 끝난다.
 * 못 이기면 예전처럼 월요일 아침이 온다 (적이 사라지고 MONDAY_GRACE 초 뒤. sim.ts 의 spawnEnemies).
 *
 * 뼈대: 상태와 부르는 자리만 있다. '1갈래' 라고 적힌 함수는 아직 아무 일도 하지 않는다 (전면 장애는 나오지 않는다)
 */
import type { Enemy, Player, World } from './sim';

/** 결전의 상태 (World.finale). 쓰러뜨린 시각은 World.outageDown 에 있다 */
export interface FinaleState {
  /** 전면 장애가 나타난 시각(게임 시간, 초). 아직이면 null */
  at: number | null;
  /** 피해의 상한: 지금 세고 있는 1초(정수)와 그 1초에 깎은 체력. 방 전체에 하나다 */
  second: number;
  dealt: number;
  /** 다음 원인(필드 아이템 cause)을 놓기까지 남은 시간(초) */
  cause: number;
}
export const newFinale = (): FinaleState => ({ at: null, second: -1, dealt: 0, cause: 0 });

/** 지금 결전 중인지: 장애 알림(hazards.ts)과 티켓(ticket.ts)은 그동안 쉰다 */
export const inFinale = (world: World): boolean => world.finale.at !== null && world.outageDown === null;

/** 원인을 주울 수 있는 거리(px): 보물상자처럼 직접 닿아야 한다 */
export const CAUSE_REACH = 16;

/** 1갈래: 등장(28:00), 단계 바꾸기, 원인 놓기. 웨이브의 스폰과 spawnThreats 뒤에 부른다 */
export function tickFinale(_world: World, _alive: readonly Player[], _dt: number): void {}

/**
 * 1갈래: 전면 장애가 이번에 실제로 받을 피해 (1초의 상한, 단계가 바뀔 때의 무적, 단계의 경계를 넘지 않기). 0 이면 받지 않는다.
 * combat.ts 의 damage 가 전면 장애일 때만 부른다. 원인으로 깎는 것은 이 상한을 지나지 않는다 (takeCause 가 직접 깎는다)
 */
export function capOutage(_world: World, _e: Enemy, dmg: number): number {
  return dmg;
}

/** 1갈래: 전면 장애가 쓰러졌다 (outageDown 적기, 졸개 치우기, 경험치 끌어오기). combat.ts 의 damage 가 상자를 떨어뜨린 뒤 부른다 */
export function outageFell(_world: World, _e: Enemy): void {}

/** 1갈래: 원인을 주웠다. sim.ts 의 takeItem 이 부른다 */
export function takeCause(_world: World, _p: Player): void {}

/**
 * 1갈래: 30:00 에 이긴 판을 끝낸다. 끝냈으면 true: 그 틱에는 더 아무 일도 하지 않는다 (시간이 정확히 1800초, 그 틱에 쓰러지는 일이 없다).
 * 끝낼 때는 world.won 과 world.over 를 켜고 over 이벤트를 넣는다. 시각을 막 올린 뒤에 부른다 (sim.ts 의 advance)
 */
export function endWon(_world: World): boolean {
  return false;
}
