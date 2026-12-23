/**
 * 장애 회고 (1.2.0): 한 판 동안 무엇이 얼마나 일했고 무엇에 쓰러졌는지 사람마다 세어 두었다가, 판이 끝날 때 한 번 보낸다 (over 의 report).
 * 세기만 한다: 판정·순위·서명(sig)·DB 어디에도 쓰지 않는다. 난수도 쓰지 않는다.
 *
 * 뼈대: 칸(RunLog)과 부르는 자리, 가장 센 한 대를 고르는 strike 만 있다. '2갈래' 라고 적힌 함수는 아직 아무것도 세지 않는다
 */
import type { AdrId } from './adr';
import { WEAPON_IDS, type EnemyId, type WeaponId } from './content';
import type { HazardKind } from './hazards';
import type { Postmortem } from './protocol';
import type { Player, World } from './sim';

/** 피해를 준 것: 무기, 그리고 무기가 아닌 결정 둘. 순서가 회고(Postmortem.dealt)에서 쓰는 번호다 */
export const DEALT_IDS = [...WEAPON_IDS, 'event_queue', 'gc'] as const;
export type DealtId = WeaponId | 'event_queue' | 'gc';

/** 맞은 한 대: 힘(방어를 빼기 전)과, 누가 어떻게 */
export interface Blow {
  power: number;
  /** 때린 적의 종류. 주인이 없는 것(장애 알림)은 null */
  enemy: EnemyId | null;
  /** 몸에 닿았는지, 어떤 위험 구역인지 */
  how: 'touch' | HazardKind;
}

/**
 * 이번 틱에 이 사람이 맞을 가장 센 한 대를 고른다 (한 틱에 하나만 맞는다. 힘이 같으면 먼저 온 것).
 * 힘이 0 인 것(OOM 에 닿음)은 맞은 것이 아니다. 닿은 피해(sim.ts)와 위험 구역(hazards.ts 의 runHazards)이 함께 쓴다
 */
export function strike(strongest: Map<Player, Blow>, p: Player, power: number, enemy: EnemyId | null, how: Blow['how']): void {
  if (power <= 0) return;
  const was = strongest.get(p);
  if (!was || power > was.power) strongest.set(p, { power, enemy, how });
}

/** 한 사람의 이번 판 기록 (Player.log). 서버의 메모리에만 있다 */
export interface RunLog {
  /** 무기마다 실제로 깎은 체력 (남은 체력까지만) */
  dealt: Partial<Record<DealtId, number>>;
  /** 받은 피해의 합과, 언제 얼마나 받았는지 (마지막 10초의 몫을 세려고 최근 것만) */
  taken: number;
  recent: { time: number; hp: number }[];
  /** 마지막으로 체력을 깎은 한 대 */
  last: Blow | null;
  /** 분마다 처치 수 */
  pace: number[];
  /** 진화와 그때의 시각(초), 고른 결정과 그때의 시각(초) */
  evo: [WeaponId, number][];
  adr: [AdrId, number][];
}
export const newLog = (): RunLog => ({ dealt: {}, taken: 0, recent: [], last: null, pace: [], evo: [], adr: [] });

/** 2갈래: by 가 src 로 hp 만큼 깎았다 (남은 체력까지만 센 값). combat.ts 의 damage 와 erase 가 부른다 */
export function noteDealt(_by: Player, _src: DealtId, _hp: number): void {}

/** 2갈래: by 가 한 마리를 잡았다. combat.ts 의 damage 와 erase 가 부른다 */
export function noteKill(_world: World, _by: Player): void {}

/** 2갈래: p 가 한 대 맞아 체력이 hp 만큼 줄었다 (방어를 뺀 값, 남은 체력까지만). sim.ts 의 피해 적용이 부른다 (방패·무적으로 막은 것은 오지 않는다) */
export function noteHurt(_world: World, _p: Player, _blow: Blow, _hp: number): void {}

/** 2갈래: 무기가 진화했다. sim.ts 의 evolve 가 부른다 */
export function noteEvo(_world: World, _p: Player, _id: WeaponId): void {}

/** 2갈래: 결정을 골랐다. adr.ts 의 takeAdr 가 부른다 */
export function noteAdr(_world: World, _p: Player, _id: AdrId): void {}

/** 2갈래: 판이 끝났을 때 이 사람에게 보낼 회고. 없으면 undefined (화면은 회고 없이 결과만 보여 준다). room.ts 의 finish 가 부른다 */
export function postmortemOf(_world: World, _p: Player): Postmortem | undefined {
  return undefined;
}
