/**
 * 결정론적 게임 시뮬레이션. 서버에서만 "진짜"로 실행된다.
 * (shared 에 둔 이유: 추후 클라이언트 예측/리플레이 검증에 동일 코드를 재사용하기 위함)
 */
import {
  CHEST_OPENING_SECONDS,
  FIELD_ITEM_FADE,
  FIELD_ITEM_INTERVAL,
  FIELD_ITEM_JITTER,
  FIELD_ITEM_MAX_DIST,
  FIELD_ITEM_MIN_DIST,
  FIELD_ITEM_TTL,
  MAGNET_INTERVAL,
  MAX_FIELD_ITEMS,
  MAX_MAGNETS,
  MAX_REVIVES,
  REVIVE_BLAST_RADIUS,
  REVIVE_HP_FRACTION,
  REVIVE_SHIELD_SECONDS,
  HEAL_DROP_COOLDOWN,
  GEM_CONTACT,
  GEM_PULL_ACCEL,
  GEM_PULL_MAX,
  GEM_PULL_SPEED,
  INVULN_SECONDS,
  MAX_CHESTS,
  MAX_ENEMIES_ALL,
  MAX_ENEMIES_REGULAR,
  MONDAY_GRACE,
  OFFER_COUNT,
  OPENING_START,
  OPENING_TIME,
  OVERTIME_PAY_MAX,
  OFFER_REROLLS,
  OFFER_TIMEOUT,
  PLAYER_BASE_HP,
  PLAYER_RADIUS,
  SPECTATOR_LEASH,
  SPECTATOR_PULL,
  SPECTATOR_SPEED,
  TICK_RATE,
  VIEW_RADIUS,
  ENEMY_VIEW_RADIUS,
  shownTime,
} from './constants';
import {
  ENEMIES,
  ENEMY_IDS,
  EVOLUTIONS,
  FIELD_ITEMS,
  FIELD_ITEM_KINDS,
  LATE_BOSS,
  PASSIVE_IDS,
  PASSIVE_SLOTS,
  PICK_ONCE,
  SHOT_KINDS,
  STAGES,
  DEFAULT_STAGE,
  STAGE_TIME,
  type StageId,
  UPGRADES,
  UPGRADE_IDS,
  WEAPON_IDS,
  WEAPON_SLOTS,
  ZONE_KINDS,
  evolutionOf,
  evolvedAway,
  isWeapon,
  readyEvolutions,
  type ChestOdds,
  type Evolution,
  type EnemyId,
  type FieldItemKind,
  type ShotKind,
  type UpgradeId,
  type WeaponId,
  type ZoneKind,
} from './content';
import { DEFAULT_STARTER, isStarter, type StarterId } from './content';
import { DEFAULT_CHARACTER, isCharacter, type CharacterId } from './characters';
import { ADR_NUMBERS, adrGem, adrHurt, askAdr, canRerollAdr, isYoloBoss, newAdrState, rerollAdr, takeAdr, tickAdr, weaponSlotsOf, type AdrId, type AdrState } from './adr';
import { CAUSE_REACH, FINALE, FINALE_TIME, causeReady, endWon, finaleWave, inWinScene, newFinale, takeCause, tickFinale, type FinaleState } from './finale';
import { HAZARD_KINDS, brainFor, dropHazards, hitInvuln, interrupt, newThreatClock, pickInvuln, runHazards, spawnThreats, think, tickAlerts, type Brain, type Hazard, type ThreatClock } from './hazards';
import { raiseGauge, tickRaise } from './raise';
import { newLog, noteEvo, noteHurt, strike, type Blow, type DealtId, type RunLog } from './report';
import { newTicketClock, tickTicket, type Ticket, type TicketClock } from './ticket';
import { Grid, auraRadius, duckState, hatchWatch, insertKey, newGem, petPosition, runWeapons, shieldWeapon, updateShots, updateZones } from './combat';
import { curseOf, effectiveStats, extraOfferChanceOf, growthOf, healAmountOf, hitDamage, luckOf, lv, maxHpOf, moveSpeedOf, pickupOf, recoveryOf } from './stats';
import type { Offer, Snapshot, TicketMsg } from './protocol';
import { derivedSecret, sfc32, type Rand, type Seed } from './rng';

/** 적 정의를 지역 상수로 잡아 둔다 (모듈 경계 너머의 이름은 틱마다 수천 번 읽으면 그 자체로 무겁다) */
const EN = ENEMIES;

/**
 * 한 판 동안 무기·패시브마다 센 횟수 (통계용. 서버가 판이 끝날 때 모아서 저장한다. 판정에는 쓰지 않는다)
 * - offered: 레벨업 선택지에 나온 횟수
 * - picked: 직접 고른 횟수 / auto: 시간이 지나 자동으로 골라진 횟수
 * - chest: 보물상자로 오른 횟수 (진화한 무기는 진화한 횟수)
 * - start: 시작 무기로 고른 것 (판마다 하나. 선택지에서 고른 것과 따로 센다: 선택률이 부풀지 않게)
 */
export interface UpgradeTally {
  offered: Partial<Record<UpgradeId, number>>;
  picked: Partial<Record<UpgradeId, number>>;
  auto: Partial<Record<UpgradeId, number>>;
  chest: Partial<Record<UpgradeId, number>>;
  start: Partial<Record<UpgradeId, number>>;
}

export const newTally = (): UpgradeTally => ({ offered: {}, picked: {}, auto: {}, chest: {}, start: {} });
const tallyUp = (map: Partial<Record<UpgradeId, number>>, id: UpgradeId): void => void (map[id] = (map[id] ?? 0) + 1);

export interface Player {
  id: number;
  name: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  /** 마지막으로 바라본 방향 (정규화) */
  fx: number;
  fy: number;
  /** 스프라이트 좌우 방향. 좌우 입력이 뚜렷할 때만 바뀐다 (위아래로 움직일 때 미세한 흔들림으로 뒤집히지 않게) */
  face: 1 | -1;
  hp: number;
  level: number;
  xp: number;
  xpNext: number;
  kills: number;
  alive: boolean;
  /**
   * 월드에 몸이 있는지: 살아 있는 캐릭터이거나, 이번 판에서 쓰러져 묘비가 남아 있다.
   * 관전으로 합류한 사람은 false 이고 누구의 화면에도 그려지지 않는다.
   */
  body: boolean;
  /**
   * 이 플레이어가 보고 있는 곳(스냅샷의 관심 영역 중심). 살아 있는 동안에는 캐릭터 위치와 같고,
   * 쓰러진 뒤(또는 관전 중)에는 입력으로 움직이는 관전 시점이다. 서버가 계산한다.
   */
  camX: number;
  camY: number;
  /**
   * 지금의 입력으로 캐릭터를 움직인 틱 수. 입력이 바뀌면 0 부터 다시 센다.
   * 스냅샷에 실려 가서, 클라이언트가 내 캐릭터를 얼마나 앞서 그릴지 계산하는 데 쓴다 (판정에는 쓰지 않는다).
   */
  held: number;
  /**
   * 이번 틱 도중에 입력이 바뀌었을 때: 지금 입력이 시작된 때(틱의 0~1)와, 그 전의 입력들이 이번 틱에 움직인 몫(방향 × 틱의 비율).
   * 서버는 입력을 도착한 때부터 적용한다. 틱 단위로 끊으면 누르고 뗀 시간과 실제로 움직인 거리가 최대 한 틱만큼 어긋나서,
   * 화면이 내 캐릭터를 앞서 그린 자리와 서버 위치가 멈출 때마다 조금씩 달라진다.
   */
  part: number;
  preX: number;
  preY: number;
  /** 가지고 있는 부활 수 (백업 + 스냅샷). 쓰러질 때 하나를 써서 그 자리에서 되살아난다 */
  revives: number;
  /** 그중 주운 백업의 수 (백업은 하나까지만 가질 수 있다. 스냅샷으로 받은 부활과 따로 센다) */
  backups: number;
  /** 야근 수당을 받은 횟수: 강화를 모두 마친 뒤 레벨업할 때마다 하나씩 (OVERTIME_PAY_MAX 까지). 모든 무기의 피해량이 오른다 (stats.ts 의 mightOf) */
  overtimePay: number;
  /** 피해를 받지 않는 남은 시간(초). 되살아난 직후에만 0 보다 크다 */
  shield: number;
  /** 한 대 맞은 뒤(또는 레벨업 선택·상자·방패 직후) 피해를 받지 않는 남은 시간(초) */
  iframe: number;
  /** 2단계 인증(보안 키) 방패: 남은 수. 맞을 때 피해 대신 하나 줄고 잠깐 무적이 된다 */
  charges: number;
  /** 이번 틱에 방패가 한 대를 막았다: 이어서 도는 무기 차례에 둘레로 반격한다 (combat.ts 의 runWeapons) */
  parry: boolean;
  /** 쉬지 않고 움직인 시간(초). 스프린트와 해커톤이 세지는 데 쓴다 */
  moveTime: number;
  /** 방해 금지 모드가 버그를 태워 모은, 아직 주지 않은 체력 (1초 몫까지. combat.ts 의 runWeapons) */
  calm: number;
  /** 러버덕이 돌고 있는 남은 시간(초). 0 이면 쉬는 중 */
  duckOn: number;
  /** 코드 프리즈가 다음에 쏠 방향 (시곗바늘 12칸 중 하나) */
  freezeDir: number;
  /** 마지막으로 커밋 히스토리 발자국을 남긴 자리 */
  trailX: number;
  trailY: number;
  /** 소환물(카나리아·부엉이·24시간 모니터링의 감시 새)의 id: 화면에서 같은 새로 이어 그리도록 고정한다 */
  pets: Partial<Record<'canary' | 'night_owl' | 'monitoring', number>>;
  /** 감시 새의 처음 각도(rad): 보물상자에서 진화할 때 카나리아가 있던 각도에서 이어 돈다 (combat.ts 의 hatchWatch) */
  watchPhase: number;
  /** 켜져 있는 남은 시간(초): 카나리아·부엉이가 폭탄을 퍼붓는 동안 */
  on: Partial<Record<UpgradeId, number>>;
  up: Partial<Record<UpgradeId, number>>;
  cd: Partial<Record<UpgradeId, number>>;
  /** 레벨업 선택지. null 이 아니면 고르는 중이다. 결정을 고르는 동안(offerKind 가 'adr')에는 빈 배열이고 카드는 adrOffers 에 있다 */
  offers: UpgradeId[] | null;
  /** 지금(또는 마지막에) 고르는 것: 레벨업의 강화인지, 결정(1.2.0. adr.ts)인지 */
  offerKind: 'up' | 'adr';
  offerTimer: number;
  /** 이번 판에 남은 선택지 새로고침 수 (OFFER_REROLLS 에서 시작하고, 배포 기도 단계마다 하나 는다. 레벨업과 결정이 같이 쓴다) */
  rerolls: number;
  /**
   * 보물상자 창을 보고 있는 남은 시간(초). 혼자 하는 판(World.solo)에서만 0 보다 크고, 그동안 월드가 멈춘다.
   * 화면이 다 봤다고 알리거나(closeChest) 시간이 지나면 0 이 된다. 그사이 뜬 선택지는 창이 닫힌 뒤에 보여 준다 (room.ts)
   */
  opening: number;
  /** 이번 판에 연 상자의 수 (강화가 든 것만). 마지막에 연 상자의 번호이기도 하다: 늦게 온 opened 가 다음 상자의 창을 닫지 않게 견준다 (room.ts) */
  chestNo: number;
  /** 고른 결정 (고른 순서), 떠 있는 결정 창의 카드, 때가 됐지만 아직 묻지 못한 결정의 번호(1~4), 마지막으로 물은 번호 (adr.ts) */
  adr: AdrId[];
  adrOffers: AdrId[];
  adrDue: number[];
  adrNo: number;
  adrState: AdrState;
  /** 이 판에 들어온 시각 (게임 시간, 초). 도중에 들어온 사람에게는 그 뒤의 결정만 묻는다 */
  joined: number;
  /** 쓰러져 있는 동안 동료가 채워 준 살리기 게이지(초) (raise.ts) */
  lift: number;
  /** 장애 회고에 쓸 기록 (report.ts. 판정에는 쓰지 않는다) */
  log: RunLog;
  /** 이번 판에서 센 무기·패시브 횟수 (통계용) */
  tally: UpgradeTally;
  /** 이 판을 시작한 무기 (STARTER_WEAPONS 중 하나. 1단계로 받았다). 순위표 기록에 남긴다 */
  start: StarterId;
  /** 캐릭터 (0.9.0. 판 도중에는 바뀌지 않는다). 능력치 배율은 stats.ts 가 이것으로 정한다. 순위표 기록에 남긴다 */
  char: CharacterId;
}

export interface Enemy {
  id: number;
  type: EnemyId;
  x: number;
  y: number;
  hp: number;
  /** 나타날 때의 체력 (보스 체력바의 기준). 테스트에서 만든 적처럼 없으면 체력바를 가득으로 본다 */
  maxHp?: number;
  /** 이동 속도 배율 (저주로 빨라진다) */
  spd: number;
  /** 얼어 있는 남은 시간(초). 얼어 있으면 움직이지도 때리지도 못한다 */
  frozen: number;
  /** 지금의 넉백 받는 배율 (방화벽에 맞을 때마다 상한까지 오른다)과 빙결 저항 (방화벽에 맞을 때마다 줄어든다) */
  kbTaken: number;
  resFreeze: number;
  /** 넉백으로 밀려나는 남은 시간(초)과 그동안의 배율 (음수면 끌려온다) */
  kbTime: number;
  kbMult: number;
  /** 한 방향으로만 가는 적(버그 떼)의 속도와 남은 수명(초). 아니면 0 */
  vx: number;
  vy: number;
  life: number;
  /** 보스: 쓰러지면 떨어뜨릴 보물상자 설정 */
  chest?: ChestOdds;
  /** YOLO 배포로 세진 보스다: 체력이 늘었고 상자가 한 단계 좋다 (adr.ts 의 isYoloBoss) */
  yolo?: true;
  /** 예고하고 때리는 적의 생각 (1.2.0. hazards.ts). 없으면 걷기만 한다 */
  brain?: Brain;
  /** 전면 장애: 지금 단계(0~2)와, 단계가 바뀌어 다치지 않는 마지막 틱 (finale.ts) */
  phase?: number;
  immune?: number;
  /** 공격별로 다음에 다시 맞을 수 있는 시각 (같은 공격에 너무 자주 맞지 않게) */
  lock?: Map<number, number>;
  /** 이번 틱에 피해를 입고 살아남았는지. 클라이언트가 피격 이펙트를 그리는 데만 쓴다 (체력은 보스만 비율로 보낸다) */
  hit: boolean;
  /** 이번 틱에 입은 피해의 합과 그 가운데 치명타가 있었는지 (화면의 피해 숫자용. 틱마다 0 으로 돌아간다) */
  dmgTick?: number;
  critTick?: boolean;
}

/** 이번 틱(또는 그 전 몇 틱)에 쓰러진 적: 화면의 피해 숫자를 위해 마지막 한 방의 피해를 한 번만 알린다 */
export interface Fallen {
  id: number;
  x: number;
  y: number;
  /** 쓰러진 틱에 입은 피해의 합 */
  dmg: number;
  crit: boolean;
  tick: number;
}

export interface Shot {
  id: number;
  kind: ShotKind;
  /** 어느 무기의 것인지 (치명타·넉백) */
  w: WeaponId;
  owner: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ttl: number;
  /** 롤백이 되돌아서는 때를 정하는 기준 시간 (그 절반에 되돌아서고, 기준 시간에 던진 자리를 지난다). 다른 무기는 처음 수명 */
  life: number;
  /** 쏜 뒤 지난 시간(초). 롤백의 움직임을 이것으로 계산한다 (ttl 은 기준 시간보다 길게 줄 수 있어서 ttl 로 셀 수 없다) */
  age: number;
  dmg: number;
  pierce: number;
  r: number;
  /** 같은 적을 다시 맞힐 수 있는 간격(초). 0 이면 적마다 한 번만 (hit 에 기록) */
  rehit: number;
  hit: Set<number>;
  /** 고양이가 방향을 바꾸기까지 남은 시간 */
  turn: number;
  /** 포크 폭탄의 스레드 (1.2.0): 몇 번째로 갈라져 나온 것인지(없으면 0)와, 이미 갈라졌는지 (스레드 하나가 한 번만) */
  gen?: number;
  split?: true;
}

/** 바닥에 생기는 공격 영역. dmg 가 0 이면 보이기만 한다 (피해는 만들 때 이미 줬다) */
export interface Zone {
  id: number;
  kind: ZoneKind;
  /** 어느 무기의 것인지 (치명타·넉백) */
  w: WeaponId;
  owner: number;
  x: number;
  y: number;
  r: number;
  /** 종류별 추가 값(0~255): 베기·광선은 각도, 세로 띠는 높이/4, 물결은 그려 줄 고리 수, 폭발은 색 */
  aux: number;
  ttl: number;
  dmg: number;
  /** 같은 적을 다시 다치게 하는 간격(초) */
  every: number;
  /** 생긴 틱 (스냅샷에는 생긴 틱에만 싣는다) */
  born: number;
  /**
   * 물결(wave)만 쓰는 서버 전용 값 (스냅샷에는 싣지 않는다): 이 물결에 이미 맞은 적의 id 와 고리 두께의 반(px).
   * 맞은 적은 적마다 두는 잠금 표(lock) 대신 물결마다 기억한다 (물결마다 새 키가 적의 잠금 표에 쌓이면 정리 비용이 커진다)
   */
  hit?: Set<number>;
  band?: number;
  /** 회고에 적을 이름이 w 와 다를 때 (가비지 컬렉션의 물결. report.ts) */
  src?: DealtId;
}

export interface Gem {
  id: number;
  x: number;
  y: number;
  v: number;
  /** 지금 이 경험치를 끌어당기고 있는 플레이어 id (없으면 제자리에 있다) */
  to?: number;
  /** 끌려가는 현재 속도 (px/s) */
  sp?: number;
  /**
   * rm -rf node_modules 나 자석이 끌어당긴 것: 주인이 레벨업을 고르는 동안 놓지 않고 그 자리에서 기다렸다가 이어서 끌려간다
   * (함께 하는 판에서 고르지 않아 시간이 다 되면 놓는다: releaseHeld)
   * (함께 하는 판에서는 고르는 동안에도 월드가 돈다. 놓아 버리면 주인의 획득 범위 밖에 그대로 남는다)
   */
  hold?: true;
}

export interface Heal {
  id: number;
  x: number;
  y: number;
}

/** 시간에 따라 맵에 놓이는 아이템. 적이 떨어뜨리는 회복 아이템(Heal)과 달리 멀리서도 미니맵에 보인다 */
export interface FieldItem {
  id: number;
  kind: FieldItemKind;
  x: number;
  y: number;
  /** 사라지기까지 남은 시간(초) */
  ttl: number;
  /** 보물상자: 떨어뜨린 보스의 상자 설정 */
  chest?: ChestOdds;
  /** 보물상자: YOLO 배포로 세진 보스의 것이라 한 단계 좋다 */
  yolo?: true;
}

export type WorldEvent =
  /** 고를 것이 생겼다 (레벨업이나 결정. Player.offerKind) */
  | { type: 'offers'; pid: number }
  | { type: 'over' }
  /** 티켓이 생겼거나, 찼거나, 끝났다: 방의 모두에게 그대로 보낸다 (ticket.ts) */
  | { type: 'ticket'; msg: TicketMsg }
  /** 보물상자를 열었다: 상자의 번호(Player.chestNo), 오른 것들 (같은 것이 여러 번 있을 수 있다)과 저마다 오른 뒤의 단계 (items 와 같은 차례), 빈 칸 대신 받은 야근 수당과 찬 체력 */
  | { type: 'chest'; pid: number; no: number; items: UpgradeId[]; levels: number[]; pay: number; heal: number }
  /** 자석을 주웠다: 이번에 끌어당기기 시작한 경험치의 수 (이미 내게 끌려오던 것은 세지 않는다) */
  | { type: 'magnet'; pid: number; gems: number }
  /**
   * 더 올릴 것이 없는 레벨업이나 보물상자라 체력을 가득 채웠다: 찬 양 (올림)과, 야근 수당을 받았으면 지금까지 받은 횟수.
   * chest: 보물상자에서 받은 수당의 횟수 (다 받았으면 0). 레벨업이면 없다. 줄 것이 하나도 없으면 레벨업은 조용하고, 상자는 알린다
   */
  | { type: 'refill'; pid: number; hp: number; overtimePay?: number; chest?: number };

/** 예약된 맵 이벤트 (버그 떼, 깨지는 테스트 포위) */
interface PendingEvent {
  kind: 'swarm' | 'ring';
  at: number;
  chance: number;
  count: number;
  life: number;
}

export interface World {
  /** 스테이지 (0.8.0). 판이 시작되기 전(대기실)에만 바꾼다 */
  stage: StageId;
  /** 혼자 하는 방 (1.2.0. room.ts 가 정한다): 보물상자를 열면 월드를 멈춘다. 함께 하는 방은 혼자 남았어도 멈추지 않는다 */
  solo: boolean;
  tick: number;
  time: number;
  paused: boolean;
  over: boolean;
  nextId: number;
  /**
   * 보이는 난수: 결과가 스냅샷에 그대로 드러나는 것(스폰 위치/종류, 재배치, 합류 위치, AI 에이전트 조준)에만 쓴다.
   * 실제 서버는 이것도 CSPRNG 로 넘긴다. 시드로 만들 때(테스트, 도구)는 sfc32 이고 암호학적이지 않다.
   */
  rng: Rand;
  /**
   * 비밀 난수: 미리 알면 이득인 것(레벨업 선택지, 회복 아이템 드롭)에만 쓴다. 서버는 CSPRNG 를 넘긴다.
   * 규칙: 두 난수가 몇 번 소비되는지는 서로의 결과에 따라 달라지면 안 된다.
   * (예: 비밀 난수 결과에 따라 보이는 난수를 한 번 더 뽑으면, 보이는 스폰이 어긋나는 것으로 비밀 결과가 새어 나간다.
   *  서버에서는 둘 다 CSPRNG 라 새어 나가도 쓸 데가 없지만, 한 겹 더 막아 두는 규칙으로 유지한다)
   */
  secret: Rand;
  players: Map<number, Player>;
  enemies: Enemy[];
  shots: Shot[];
  zones: Zone[];
  gems: Gem[];
  heals: Heal[];
  items: FieldItem[];
  /** 다음 필드 아이템이 놓이기까지 남은 시간(초) */
  itemCd: number;
  /** 다음 자석이 놓이기까지 남은 시간(초). 다른 필드 아이템과 따로 센다 */
  magnetCd: number;
  /** 마지막 step 에서 틱이 실제로 진행됐는지 (멈춰 있으면 false) */
  stepped: boolean;
  /** 다음 회복 아이템이 떨어질 수 있을 때까지 남은 시간(초) */
  healCd: number;
  /** 지금 웨이브(분). -1 이면 아직 시작 전 */
  wave: number;
  /** 다음 스폰 시도까지 남은 시간(초) */
  spawnCd: number;
  /** 이번 분의 저주 배율 (분이 바뀔 때 살아 있는 사람들의 평균으로 정한다: 속도·수·빈도에 쓴다) */
  waveCurse: number;
  pending: PendingEvent[];
  /** 수명보다 일찍 없어진 바닥 영역 (날아간 커밋): 클라이언트에 지우라고 한 번 알린다 */
  gone: { id: number; tick: number }[];
  /** 쓰러진 적 (gone 처럼 몇 틱 남겨 두고, 스냅샷은 아직 보내지 않은 것만 싣는다) */
  fallen: Fallen[];
  /** 30분이 지났는지 (적을 모두 지우고 1분마다 '월요일 아침'을 보낸다)와 다음 것까지 남은 시간 */
  overtime: boolean;
  reaperCd: number;
  /** 적의 예고 공격과 그 시계 (1.2.0. hazards.ts) */
  hazards: Hazard[];
  threat: ThreatClock;
  /** 결전의 상태와, 전면 장애를 쓰러뜨린 시각(게임 시간, 초. 아직이면 null), 이긴 채로 끝났는지 (finale.ts) */
  finale: FinaleState;
  outageDown: number | null;
  won: boolean;
  /** 지금 열려 있는 티켓과 티켓의 시계 (ticket.ts) */
  ticket: Ticket | null;
  tickets: TicketClock;
  /** 이번 판에서 팀이 쓰러진 동료를 살린 횟수 (raise.ts) */
  raised: number;
  events: WorldEvent[];
}

/** 월드가 쓸 두 난수를 직접 넘길 때의 모양 (서버: 둘 다 CSPRNG) */
export interface WorldRandom {
  rng: Rand;
  secret: Rand;
}

/**
 * 새 월드.
 * - 시드(숫자 = 테스트용, splitmix32 로 128비트로 펼침 / 32비트 단어 4개): 같은 시드는 같은 판을 만든다 (테스트, 밸런스 도구).
 *   secret 을 주지 않으면 시드에서 유도한 별도의 결정론적 난수를 쓴다.
 * - { rng, secret }: 난수 함수를 그대로 쓴다. 실제 서버는 이쪽으로 CSPRNG 두 개를 넘긴다 (재현할 수 없고, 예측할 수도 없다).
 */
export function createWorld(source: Seed | WorldRandom, secret?: Rand): World {
  const random: WorldRandom =
    typeof source === 'object' && 'rng' in source ? source : { rng: sfc32(source), secret: secret ?? derivedSecret(source) };
  return {
    stage: DEFAULT_STAGE,
    solo: false,
    tick: 0,
    time: 0,
    paused: false,
    over: false,
    nextId: 1,
    rng: random.rng,
    secret: random.secret,
    players: new Map(),
    enemies: [],
    shots: [],
    zones: [],
    gems: [],
    heals: [],
    healCd: HEAL_DROP_COOLDOWN,
    items: [],
    itemCd: fieldItemDelay(random.secret),
    magnetCd: magnetDelay(random.secret),
    stepped: false,
    wave: -1,
    spawnCd: 0,
    waveCurse: 1,
    pending: [],
    gone: [],
    fallen: [],
    overtime: false,
    reaperCd: 0,
    hazards: [],
    threat: newThreatClock(),
    finale: newFinale(),
    outageDown: null,
    won: false,
    ticket: null,
    tickets: newTicketClock(),
    raised: 0,
    events: [],
  };
}

export { maxHpOf };
/** 레벨 n 까지 모은 경험치의 합 (뱀서 위키의 계산식): min(5 + 1.5·floor(n/20), 8)·n² */
const xpTotal = (n: number): number => Math.min(5 + 1.5 * Math.floor(n / 20), 8) * n * n;
/** 레벨 L 에서 L+1 로 오르는 데 필요한 경험치 (1→2: 5, 2→3: 15, ... 19→20: 185, 20→21: 795, ...) */
export const xpForLevel = (level: number): number => xpTotal(level) - xpTotal(level - 1);

/**
 * 플레이어를 추가한다.
 * spectator 가 true 면 캐릭터 없이 관전으로만 들어온다 (이번 판이 끝날 때까지 시점만 움직일 수 있다).
 * start: 시작 무기 (1단계로 받는다). 허용 목록 밖의 값이면 기본 무기로 시작한다 (검증은 서버의 Room 이 먼저 한다)
 */
export function addPlayer(
  world: World,
  name: string,
  spectator = false,
  start: StarterId = DEFAULT_STARTER,
  char: CharacterId = DEFAULT_CHARACTER,
): Player {
  if (!isStarter(start)) start = DEFAULT_STARTER;
  if (!isCharacter(char)) char = DEFAULT_CHARACTER;
  const id = world.nextId++;
  // 합류 시 기존 플레이어 근처에 스폰
  const anchor = [...world.players.values()].find((p) => p.alive);
  const a = world.rng() * Math.PI * 2;
  const x = (anchor?.x ?? 0) + Math.cos(a) * 24;
  const y = (anchor?.y ?? 0) + Math.sin(a) * 24;
  const p: Player = {
    id,
    name,
    x,
    y,
    dx: 0,
    dy: 0,
    fx: 1,
    fy: 0,
    face: 1,
    hp: spectator ? 0 : maxHpOf({ up: {}, char }),
    level: 1,
    xp: 0,
    xpNext: xpForLevel(1),
    kills: 0,
    alive: !spectator,
    body: !spectator,
    camX: x,
    camY: y,
    held: 0,
    part: 0,
    preX: 0,
    preY: 0,
    revives: 0,
    backups: 0,
    overtimePay: 0,
    shield: 0,
    iframe: 0,
    charges: 0,
    parry: false,
    moveTime: 0,
    calm: 0,
    duckOn: 0,
    freezeDir: 0,
    trailX: Number.NaN,
    trailY: Number.NaN,
    pets: {},
    watchPhase: 0,
    on: {},
    up: { [start]: 1 },
    cd: {},
    offers: null,
    offerKind: 'up',
    offerTimer: 0,
    rerolls: OFFER_REROLLS,
    opening: 0,
    chestNo: 0,
    adr: [],
    adrOffers: [],
    adrDue: [],
    adrNo: 0,
    adrState: newAdrState(),
    joined: world.time,
    lift: 0,
    log: newLog(),
    tally: { ...newTally(), start: { [start]: 1 } },
    start,
    char,
  };
  world.players.set(id, p);
  return p;
}

/**
 * 판이 시작되기 전(대기실)에 시작 무기를 바꾼다. 바꿨으면 true.
 * 월드가 한 틱이라도 돌았으면(판이 시작됐다) 바꾸지 않는다: 판 도중에 무기를 바꿀 수 없다.
 * 허용 목록 밖의 값, 몸이 없는 관전자, 같은 무기도 바꾸지 않는다.
 */
export function setStarter(world: World, id: number, start: StarterId): boolean {
  const p = world.players.get(id);
  if (!p || !p.body || world.tick !== 0 || !isStarter(start) || p.start === start) return false;
  p.start = start;
  // 시작 무기 말고는 아직 아무것도 없다 (대기실). 무기에 딸린 상태도 처음으로 돌린다
  p.up = { [start]: 1 };
  p.cd = {};
  p.on = {};
  p.pets = {};
  p.watchPhase = 0;
  p.tally.start = { [start]: 1 };
  return true;
}

/**
 * 판이 시작되기 전(대기실)에 캐릭터를 바꾼다. 바꿨으면 true. 규칙은 setStarter 와 같다
 * (판이 시작됐거나, 목록 밖의 값, 관전자, 같은 캐릭터면 바꾸지 않는다). 체력은 새 캐릭터의 최대 체력으로 채운다
 */
export function setCharacter(world: World, id: number, char: CharacterId): boolean {
  const p = world.players.get(id);
  if (!p || !p.body || world.tick !== 0 || !isCharacter(char) || p.char === char) return false;
  p.char = char;
  p.hp = maxHpOf(p);
  return true;
}

export function removePlayer(world: World, id: number): void {
  world.players.delete(id);
}

/**
 * 입력 적용. 값은 이미 파싱 단계에서 유한/범위 검증됨. 여기서 길이를 1 이하로 다시 강제한다.
 * at: 이번 틱의 어디쯤에서 도착했는지 (0~1. 서버가 자기 시계로 잰 값이다: 클라이언트가 보내는 값이 아니다).
 * 그 앞부분은 이전 입력으로, 뒷부분은 새 입력으로 움직인다. 어느 쪽이든 길이가 1 이하라서 한 틱에 가는 거리는 늘지 않는다.
 */
export function setInput(world: World, id: number, dx: number, dy: number, at = 0): void {
  const p = world.players.get(id);
  if (!p) return;
  const len = Math.hypot(dx, dy);
  if (len > 1) {
    dx /= len;
    dy /= len;
  }
  // 한 틱 안에서 시간은 앞으로만 간다 (늦게 온 입력이 앞의 입력이 쓴 시간을 다시 쓰지 못한다)
  const t = Math.min(1, Math.max(p.part, Number.isFinite(at) ? at : 0));
  p.preX += p.dx * (t - p.part);
  p.preY += p.dy * (t - p.part);
  p.part = t;
  p.dx = dx;
  p.dy = dy;
  p.held = 0;
}

/**
 * 레벨업이나 결정의 선택. 서버가 제시한 선택지의 인덱스만 받는다. 유효하지 않으면 false.
 * auto: 시간이 지나 서버가 대신 고른 것 (통계에서 따로 센다)
 */
export function pickOffer(world: World, id: number, choice: number, auto = false): boolean {
  const p = world.players.get(id);
  if (!p || !p.offers) return false;
  if (p.offerKind === 'adr') {
    if (!takeAdr(world, p, choice)) return false;
  } else {
    const up = p.offers[choice];
    if (up === undefined) return false;
    tallyUp(auto ? p.tally.auto : p.tally.picked, up);
    levelUp(p, up);
  }
  p.offers = null;
  p.offerTimer = 0;
  if (auto) releaseHeld(world, p);
  // 고르고 나서 잠깐 무적 (뱀서: 레벨업 뒤 "a brief moment of invulnerability")
  p.iframe = Math.max(p.iframe, pickInvuln());
  checkLevelUp(world, p);
  return true;
}

/**
 * 고르지 않아 시간이 다 된 사람(자리를 비웠거나 연결이 끊겼다)을 기다리던 경험치(자석, rm -rf node_modules 가 끈 것)를 그 자리에 놓는다.
 * 함께 하는 판에서만: 고르는 동안에도 월드가 돌아서, 놓지 않으면 레벨업마다 20초씩 맵의 경험치가 묶여 동료가 줍지 못한다.
 * 놓인 것은 보통 경험치처럼 가까이 온 사람이 끌어당긴다. 혼자 하는 판은 고르는 동안 월드가 멈춰 있으므로 놓지 않는다 (놓으면 손해만 본다)
 */
function releaseHeld(world: World, p: Player): void {
  let others = false;
  for (const q of world.players.values()) if (q !== p && q.alive) others = true;
  if (!others) return;
  for (const g of world.gems) {
    if (g.to !== p.id || !g.hold) continue;
    g.to = undefined;
    g.sp = undefined;
    g.hold = undefined;
  }
}

/** 한 판에 가질 수 있는 새로고침의 최대: 시작할 때의 수 + 배포 기도를 최대 단계까지 올리며 받는 수 (화면의 표시 상한) */
export const MAX_REROLLS = OFFER_REROLLS + UPGRADES.deploy_prayer.max;

/** 강화 하나를 한 단계 올린다 (레벨업 선택과 보물상자가 같이 쓴다) */
function levelUp(p: Player, up: UpgradeId): void {
  const before = lv(p, up);
  const hpBefore = maxHpOf(p);
  p.up[up] = Math.min(UPGRADES[up].max, before + 1);
  const raised = lv(p, up) > before;
  // 스냅샷: 고를 때마다 부활을 하나 준다
  if (up === 'snapshot') p.revives++;
  // 배포 기도: 단계가 오를 때마다 새로고침을 하나 준다 (최대 단계면 오르지 않으므로 주지 않는다)
  if (up === 'deploy_prayer' && raised) p.rerolls++;
  // 다크 모드: 늘어난 최대 체력만큼 바로 채운다 (우리 규칙. 뱀서 Hollow Heart 는 채우지 않아 고른 순간 아무 변화가 없었다)
  if (up === 'dark_mode' && p.alive) p.hp = Math.min(maxHpOf(p), p.hp + maxHpOf(p) - hpBefore);
  // 무기는 얻거나 오르면 바로 한 번 쓴다 (뱀서). 러버덕·카나리아·부엉이는 바로 켜진다
  if (isWeapon(up)) {
    p.cd[up] = 0;
    if (up === 'canary' || up === 'night_owl') p.on[up] = 0;
  }
}

export function offersOf(p: Player): Offer[] {
  return (p.offers ?? []).map((id) => ({ id, level: lv(p, id) + 1 }));
}

/**
 * 레벨업 선택지 새로고침 (한 판에 OFFER_REROLLS 번). 지금 보이는 카드를 빼고 레벨업과 같은 규칙(drawOffers)으로 다시 뽑는다.
 * - 카드 수는 그대로다 (배포 기도로 4개였으면 4개). 뺀 나머지로 모자라면 지금 카드 중에서 무작위로 채운다
 * - 새로 나올 것이 하나도 없으면(올릴 수 있는 것이 이미 다 나와 있다) 받지 않는다: 횟수가 줄지 않는다
 * - 제한 시간은 처음부터 다시 센다
 * 모두 비밀 난수로 정한다. 통계의 offered 에는 새로 나온 카드만 더한다 (그대로 남은 카드는 이미 셌다)
 */
export function rerollOffers(world: World, id: number): boolean {
  const p = world.players.get(id);
  if (!p || !p.offers || !canReroll(p)) return false;
  if (p.offerKind === 'adr') return rerollAdr(world, p);
  const old = p.offers;
  const fresh = offerPool(p).filter((u) => !old.includes(u));
  const next = drawOffers(world, p, fresh, Math.min(old.length, fresh.length));
  const keep = [...old];
  while (next.length < old.length && keep.length > 0) next.push(keep.splice(Math.floor(world.secret() * keep.length), 1)[0]!);
  shuffleOffers(world, next);
  p.rerolls--;
  for (const u of next) if (!old.includes(u)) tallyUp(p.tally.offered, u);
  p.offers = next;
  p.offerTimer = 0;
  world.events.push({ type: 'offers', pid: p.id });
  return true;
}

/** 지금 새로고침할 수 있는지: 선택 중이고, 횟수가 남았고, 지금 카드 말고 나올 수 있는 것이 있다 */
export function canReroll(p: Player): boolean {
  const shown = p.offers;
  if (!shown || p.rerolls <= 0) return false;
  if (p.offerKind === 'adr') return canRerollAdr(p);
  return offerPool(p).some((u) => !shown.includes(u));
}

/** 다음 필드 아이템까지의 시간. 비밀 난수로 정해서 언제 나올지 관찰로 맞힐 수 없다 */
function fieldItemDelay(secret: Rand): number {
  return FIELD_ITEM_INTERVAL * (1 - FIELD_ITEM_JITTER + 2 * FIELD_ITEM_JITTER * secret());
}

/** 다음 자석까지의 시간. 필드 아이템처럼 비밀 난수로 흔든다 */
function magnetDelay(secret: Rand): number {
  return MAGNET_INTERVAL * (1 - FIELD_ITEM_JITTER + 2 * FIELD_ITEM_JITTER * secret());
}

/**
 * 필드 아이템 하나를 놓는다. 누구 근처에, 어느 방향·거리에, 무엇을 놓을지 모두 비밀 난수로 정한다
 * (보이는 난수를 쓰지 않으므로 적 스폰의 흐름에 영향을 주지 않는다).
 * kind 를 주면(자석) 종류는 굴리지 않고 그것을 놓는다.
 */
function spawnFieldItem(world: World, alive: Player[], fixed?: FieldItemKind): void {
  const anchor = alive[Math.floor(world.secret() * alive.length)]!;
  const a = world.secret() * Math.PI * 2;
  const d = FIELD_ITEM_MIN_DIST + world.secret() * (FIELD_ITEM_MAX_DIST - FIELD_ITEM_MIN_DIST);
  const x = anchor.x + Math.cos(a) * d;
  const y = anchor.y + Math.sin(a) * d;
  if (fixed) {
    world.items.push({ id: world.nextId++, kind: fixed, x, y, ttl: FIELD_ITEM_TTL });
    return;
  }
  const total = FIELD_ITEM_KINDS.reduce((sum, k) => sum + FIELD_ITEMS[k].weight, 0);
  let roll = world.secret() * total;
  let kind: FieldItemKind = FIELD_ITEM_KINDS[0];
  for (const k of FIELD_ITEM_KINDS) {
    roll -= FIELD_ITEMS[k].weight;
    if (roll < 0) {
      kind = k;
      break;
    }
  }
  world.items.push({ id: world.nextId++, kind, x, y, ttl: FIELD_ITEM_TTL });
}

/** 피자·LGTM·백업처럼 저절로 놓이는 것 (MAX_FIELD_ITEMS 로 세는 것). 보물상자와 자석, 결전의 원인은 따로 센다 */
const isRegularItem = (it: FieldItem): boolean => it.kind !== 'chest' && it.kind !== 'magnet' && it.kind !== 'cause';

/** 이 플레이어가 지금 이 아이템을 주울 수 있는지 (못 줍는 것은 그 자리에 남는다) */
function canTake(p: Player, kind: FieldItemKind): boolean {
  // 화면에 보이는 체력(올림)이 가득이면 회복 아이템을 써 버리지 않는다
  if (kind === 'heal') return Math.ceil(p.hp) < Math.ceil(maxHpOf(p));
  // 백업은 하나만 가질 수 있다 (스냅샷으로 받은 부활은 따로 센다)
  if (kind === 'revive') return p.backups < MAX_REVIVES;
  return true;
}

/** 회복 아이템: 30, 워라밸 0.2 마다 20% 더 (뱀서 Floor Chicken) */
function heal(p: Player): void {
  p.hp = Math.min(maxHpOf(p), p.hp + healAmountOf(p));
}

function takeItem(world: World, p: Player, it: FieldItem): void {
  const kind = it.kind;
  if (kind === 'heal') {
    heal(p);
  } else if (kind === 'chest') {
    openChest(world, p, it.chest ?? [1, 0, 0, 0], it.yolo === true);
  } else if (kind === 'revive') {
    p.revives++;
    p.backups++;
  } else if (kind === 'magnet') {
    pullAllGems(world, p);
  } else if (kind === 'cause') {
    takeCause(world, p);
  } else {
    // 지금 레벨을 채우는 데 필요한 만큼을 통째로 준다: 정확히 한 레벨 오르고, 모으던 경험치는 그대로 남는다
    p.xp += p.xpNext;
    checkLevelUp(world, p);
  }
}

/**
 * 자석 (뱀서 Vacuum): 맵의 경험치를 거리와 상관없이 모두 이 사람에게 끌어당긴다. 주운 순간 땅에 있는 것만 (나중에 떨어지는 것은 끌지 않는다).
 * - 다른 살아 있는 사람이 지금 끌어당기고 있는 것은 그대로 둔다 (곧 그 사람이 먹는다). 그 사람이 레벨업을 고르는 중이라
 *   기다리고 있는 것(앞서 주운 자석이나 rm -rf node_modules 가 끈 것)과, 쓰러졌거나 나간 사람이 끌던 것은 내가 가져온다
 *   (함께 하는 판에서 동료가 고르는 동안 맵의 경험치가 묶여 있으면, 내 자석으로 다시 가져올 수 있게)
 * - rm -rf node_modules 가 끈 것처럼(hold) 내가 레벨업을 고르는 동안에도 놓지 않고 그 자리에서 기다렸다가 이어서 끌려간다
 *   (자석으로 레벨이 여러 번 오를 수 있고, 함께 하는 판에서는 고르는 동안에도 월드가 돈다. 놓아 버리면 내 획득 범위 밖에 그대로 남는다).
 *   고르지 않고 시간이 다 되면 놓는다 (pickOffer)
 */
function pullAllGems(world: World, p: Player): void {
  world.events.push({ type: 'magnet', pid: p.id, gems: pullGems(world, p) });
}

/**
 * 자석과 같은 규칙으로 맵의 경험치를 p 에게 끌어당긴다 (알림 없이. 전면 장애를 쓰러뜨렸을 때도 쓴다: finale.ts). 새로 끌기 시작한 수를 돌려준다.
 * mine 을 주면 그것이 참인 것만 (함께 쓰러뜨렸으면 저마다 가까운 것을 갖는다)
 */
export function pullGems(world: World, p: Player, mine?: (g: Gem) => boolean): number {
  let pulled = 0;
  for (const g of world.gems) {
    if (mine && !mine(g)) continue;
    if (g.to !== p.id) {
      const owner = g.to === undefined ? undefined : world.players.get(g.to);
      if (owner && owner.alive && owner.offers === null) continue;
      g.to = p.id;
      g.sp = GEM_PULL_SPEED;
      pulled++;
    }
    g.hold = true;
  }
  return pulled;
}

/**
 * 보물상자를 연다 (뱀서 Treasure Chest). 5개 → 3개 → 1개 순서로 각각 따로 굴려 처음 성공한 것과 보스에 정해진 기본 단계 중
 * 큰 쪽 (셋 다 실패하면 기본 단계). 기본 단계보다 적게 나오지는 않는다: 기본이 3개인 상자에서 1개 굴림이 성공해도 3개다
 * (예전에는 1개가 되어, 운이 그 확률을 올리는 바람에 운이 좋을수록 덜 받았다).
 * 확률에는 운을 곱한다. 들어 있는 것은 가진 무기·패시브 중 아직 최대가 아닌 것을 하나씩 무작위로 (같은 것이 또 나올 수 있다).
 * 다만 진화할 수 있는 것이 있으면 그 몫은 진화가 먼저 차지한다 (EVOLUTIONS 순서, 한 상자에서 여러 번도 된다).
 * 진화할 것이 없으면 재료부터 올린다 (1.2.0. materialsOf): 진화의 조건은 그대로 두고 상자가 진화 쪽으로 데려가게.
 * 올릴 것이 없는 몫(강화를 모두 마쳤다)은 저마다 야근 수당 하나다 (1.2.0). 체력도 가득 찬다: 레벨업과 같은 규칙이다 (payOvertime).
 * yolo: YOLO 배포로 세진 보스의 상자는 굴린 결과보다 한 단계 좋다.
 * 모두 비밀 난수로 정한다 (진화와 체력 채우기는 난수를 쓰지 않는다).
 * 혼자 하는 판은 상자 창을 보여 주는 동안 멈춘다 (p.opening. 화면이 다 봤다고 알리거나 시간이 지나면 이어진다: closeChest).
 * 강화가 하나도 들지 않은 상자는 멈추지 않는다: 레벨업의 야근 수당처럼 알리기만 한다 (refill)
 */
function openChest(world: World, p: Player, odds: ChestOdds, yolo: boolean): void {
  const [base, p5, p3, p1] = odds;
  const luck = luckOf(p);
  const roll = (pct: number): boolean => world.secret() * 100 < pct * luck;
  // 굴리는 순서와 횟수는 예전과 같다 (처음 성공한 데서 멈춘다)
  const rolled = roll(p5) ? 3 : roll(p3) ? 2 : roll(p1) ? 1 : 0;
  const tier = Math.min(3, Math.max(base, rolled) + (yolo ? ADR_NUMBERS.yolo.tier : 0));
  const n = tier === 3 ? 5 : tier === 2 ? 3 : 1;
  const items: UpgradeId[] = [];
  // 오른 뒤의 단계도 함께 알린다: 화면이 마지막으로 본 단계는 한 장 늦을 수 있다 (선택지를 고르자마자 옆의 상자가 열리면 고른 것이 아직 없다)
  const levels: number[] = [];
  for (let i = 0; i < n; i++) {
    const evo = readyEvolutions(p.up)[0];
    if (evo) {
      evolve(world, p, evo);
      tallyUp(p.tally.chest, evo.id);
      items.push(evo.id);
      levels.push(1);
      continue;
    }
    // 한 번만 고르는 것(PICK_ONCE: 저주)은 올리지 않는다
    const owned = UPGRADE_IDS.filter((u) => lv(p, u) > 0 && lv(p, u) < UPGRADES[u].max && !PICK_ONCE.includes(u));
    if (owned.length === 0) break;
    const materials = materialsOf(p, owned);
    const pool = materials.length > 0 ? materials : owned;
    const up = pool[Math.floor(world.secret() * pool.length)]!;
    tallyUp(p.tally.chest, up);
    levelUp(p, up);
    items.push(up);
    levels.push(lv(p, up));
  }
  p.iframe = Math.max(p.iframe, INVULN_SECONDS);
  const empty = n - items.length;
  const { pay, hp } = empty > 0 ? payOvertime(p, empty) : { pay: 0, hp: 0 };
  if (items.length === 0) {
    world.events.push({ type: 'refill', pid: p.id, hp, chest: pay, ...(pay > 0 ? { overtimePay: p.overtimePay } : {}) });
    return;
  }
  p.chestNo++;
  if (world.solo) p.opening = CHEST_OPENING_SECONDS;
  world.events.push({ type: 'chest', pid: p.id, no: p.chestNo, items, levels, pay, heal: hp });
}

/** owned(올릴 수 있는 것) 가운데 진화의 재료 무기: 그 진화에 함께 쓰이는 다른 재료와 짝 패시브를 이미 모두 가지고 있어, 단계만 채우면 진화한다 */
function materialsOf(p: Player, owned: readonly UpgradeId[]): UpgradeId[] {
  const near = EVOLUTIONS.filter((e) => e.from.every((f) => lv(p, f) > 0) && (e.with === null || lv(p, e.with) > 0));
  return owned.filter((u) => near.some((e) => (e.from as readonly UpgradeId[]).includes(u)));
}

/**
 * 진화: 재료 무기를 칸에서 빼고 진화한 무기를 넣는다 (짝 패시브는 그대로). 바로 한 번 쓴다.
 * 24시간 모니터링은 재료를 빼기 전에 감시 새를 띄운다: 카나리아의 id 와 각도를 이어받아, 이 틱의 스냅샷부터 같은 새로 보인다
 * (예전에는 다음에 무기가 돌 때 정해져서, 진화한 틱과 곧바로 레벨업을 고르는 동안 새가 보이지 않았다).
 * 보안 키는 방패를 바로 가득 채운다. 걸은 시간(해커톤)은 플레이어의 것이라 그대로 이어지고, 이미 땅에 있던 발자국은 제 시간만큼 남는다
 */
function evolve(world: World, p: Player, evo: Evolution): void {
  noteEvo(world, p, evo.id);
  if (evo.id === 'monitoring') hatchWatch(world, p);
  for (const f of evo.from) {
    delete p.up[f];
    delete p.cd[f];
    delete p.on[f];
  }
  p.up[evo.id] = 1;
  p.cd[evo.id] = 0;
  if (evo.id === 'security_key') insertKey(p);
}

/** 쓰러질 순간에 부활을 하나 써서 그 자리에서 되살아난다 */
function revive(world: World, p: Player): void {
  p.revives--;
  // 백업부터 쓴다 (다음 백업을 주울 수 있게)
  if (p.backups > 0) p.backups--;
  // 스냅샷으로 받은 부활을 다 쓰면 스냅샷이 칸에서 빠진다 (뱀서 Tiragisu: 다시 얻을 수 있다)
  else if (p.revives <= p.backups) delete p.up.snapshot;
  standUp(world, p);
}

/** 그 자리에서 다시 일어난다 (부활과, 동료가 살린 것: raise.ts): 체력 절반, 잠깐 무적, 둘레의 적을 밀어낸다. 부활 수는 부르는 쪽이 센다 */
export function standUp(world: World, p: Player): void {
  p.alive = true;
  p.lift = 0;
  p.hp = Math.ceil(maxHpOf(p) * REVIVE_HP_FRACTION);
  p.shield = REVIVE_SHIELD_SECONDS;
  // 주변의 적을 반경 밖으로 밀어낸다. 방향은 지금 있는 쪽 그대로 (겹쳐 있으면 적마다 다른 고정된 방향)
  for (const e of world.enemies) {
    const dx = e.x - p.x;
    const dy = e.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d >= REVIVE_BLAST_RADIUS) continue;
    const a = d > 0.001 ? Math.atan2(dy, dx) : e.id * 2.399963;
    e.x = p.x + Math.cos(a) * REVIVE_BLAST_RADIUS;
    e.y = p.y + Math.sin(a) * REVIVE_BLAST_RADIUS;
  }
}

/**
 * 레벨업 선택지 (뱀서 Level up 규칙).
 * - 가진 것은 최대 단계 전까지, 새 것은 칸이 남아 있을 때만 (무기 6칸, 패시브 6칸)
 * - 칸이 다 차지 않았으면 먼저 두 번, 확률 1 + 0.3x - 1/운 (x: 짝수 레벨 2, 홀수 레벨 1) 으로 가진 것 하나씩을 넣는다
 * - 나머지는 rarity 를 무게로 겹치지 않게 뽑는다. 3개, 확률 1 - 1/운 으로 4개
 * - 올릴 것이 하나도 없으면(강화를 모두 마쳤다) 선택지 대신 야근 수당(피해량 +2%)을 주고 체력을 가득 채운다 (뱀서는 금화나 닭고기를 준다. 우리 규칙)
 * 모두 비밀 난수로 정한다: 보이는 스폰을 관찰해도 다음 선택지를 알 수 없게.
 * 전면 장애를 이긴 장면이 보이는 동안에는 모아 두었다가, 끝난 틱에 advance 가 다시 부른다 (finale.ts 의 inWinScene)
 */
function checkLevelUp(world: World, p: Player): void {
  if (inWinScene(world)) return;
  while (p.offers === null && p.xp >= p.xpNext - 1e-9) {
    p.xp = Math.max(0, p.xp - p.xpNext);
    p.level++;
    p.xpNext = xpForLevel(p.level);
    const pool = offerPool(p);
    if (pool.length === 0) {
      refill(world, p);
      continue;
    }
    const count = Math.min(pool.length, OFFER_COUNT + (world.secret() < extraOfferChanceOf(p) ? 1 : 0));
    const picked = drawOffers(world, p, pool, count);
    shuffleOffers(world, picked);
    p.offers = picked;
    p.offerKind = 'up';
    p.offerTimer = 0;
    for (const u of picked) tallyUp(p.tally.offered, u);
    world.events.push({ type: 'offers', pid: p.id });
  }
}

/**
 * 보물상자 창을 닫는다: 다 봤다는 메시지(opened)가 왔거나, 시간이 다 됐거나, 새 연결이 이어받았다. 닫을 창이 없으면 false.
 * 창을 보는 동안 뜬 선택지가 있으면 이제 보여 준다 (그동안 제한 시간은 흐르지 않았다).
 * 선택지를 고른 뒤처럼 잠깐 무적이다: 창에 가려져 있던 예고 공격이 닫자마자 터지지 않게
 */
export function closeChest(world: World, id: number): boolean {
  const p = world.players.get(id);
  if (!p || p.opening <= 0) return false;
  p.opening = 0;
  p.iframe = Math.max(p.iframe, pickInvuln());
  if (p.offers) world.events.push({ type: 'offers', pid: p.id });
  return true;
}

/**
 * 올릴 강화가 없을 때 대신 주는 것 (레벨업과 보물상자): 야근 수당 times 번(모두 합쳐 OVERTIME_PAY_MAX 까지)과 가득 찬 체력.
 * 실제로 받은 횟수와, 화면에 보이는 체력(올림)으로 센 찬 양을 돌려준다
 */
function payOvertime(p: Player, times: number): { pay: number; hp: number } {
  const max = maxHpOf(p);
  const pay = Math.min(times, OVERTIME_PAY_MAX - p.overtimePay);
  const hp = Math.max(0, Math.ceil(max) - Math.ceil(p.hp));
  p.overtimePay += pay;
  p.hp = Math.max(p.hp, max);
  return { pay, hp };
}

/**
 * 강화를 모두 마친 뒤의 레벨업: 야근 수당을 하나 더 받고(OVERTIME_PAY_MAX 까지) 체력을 가득 채운다.
 * 수당을 다 받았고 화면에 보이는 체력(올림)도 이미 가득이면 아무것도 하지 않는다 (알림도 없다).
 * 쓰러진 사람에게는 오지 않는다 (경험치는 살아 있는 사람만 줍는다)
 */
function refill(world: World, p: Player): void {
  if (!p.alive) return;
  const { pay, hp } = payOvertime(p, 1);
  if (pay === 0 && hp === 0) return;
  world.events.push({ type: 'refill', pid: p.id, hp, ...(pay > 0 ? { overtimePay: p.overtimePay } : {}) });
}

/** 선택지에 나올 수 있는 것: 가진 것은 최대 단계 전까지(한 번만 고르는 것은 가진 뒤에는 나오지 않는다), 새 것은 칸이 남아 있을 때만 */
function offerPool(p: Player): UpgradeId[] {
  const weapons = WEAPON_IDS.filter((u) => lv(p, u) > 0).length;
  const passives = PASSIVE_IDS.filter((u) => lv(p, u) > 0).length;
  return UPGRADE_IDS.filter((u) => {
    const l = lv(p, u);
    if (l >= UPGRADES[u].max) return false;
    if (l > 0) return !PICK_ONCE.includes(u);
    // 진화한 무기는 보물상자로만 얻는다. 진화해서 없어진 재료 무기도 다시 나오지 않는다
    if (evolutionOf(u) || evolvedAway(p.up, u)) return false;
    return isWeapon(u) ? weapons < weaponSlotsOf(p) : passives < PASSIVE_SLOTS;
  });
}

/** pool 에서 count 개를 겹치지 않게 뽑는다 (가진 것을 먼저 넣는 굴림, 나머지는 rarity 무게). count 는 pool 의 길이 이하 */
function drawOffers(world: World, p: Player, pool: UpgradeId[], count: number): UpgradeId[] {
  const weapons = WEAPON_IDS.filter((u) => lv(p, u) > 0).length;
  const passives = PASSIVE_IDS.filter((u) => lv(p, u) > 0).length;
  const picked: UpgradeId[] = [];
  if (weapons < weaponSlotsOf(p) || passives < PASSIVE_SLOTS) {
    const ownedChance = 1 + 0.3 * (p.level % 2 === 0 ? 2 : 1) - 1 / luckOf(p);
    for (let k = 0; k < 2 && picked.length < count; k++) {
      if (world.secret() >= ownedChance) continue;
      const owned = pool.filter((u) => lv(p, u) > 0 && !picked.includes(u));
      if (owned.length > 0) picked.push(owned[Math.floor(world.secret() * owned.length)]!);
    }
  }
  while (picked.length < count) {
    const rest = pool.filter((u) => !picked.includes(u));
    let roll = world.secret() * rest.reduce((sum, u) => sum + UPGRADES[u].rarity, 0);
    let choice = rest[rest.length - 1]!;
    for (const u of rest) {
      roll -= UPGRADES[u].rarity;
      if (roll < 0) {
        choice = u;
        break;
      }
    }
    picked.push(choice);
  }
  return picked;
}

/** 보여 주는 순서도 섞는다 (가진 것이 늘 앞에 오지 않게) */
function shuffleOffers(world: World, picked: UpgradeId[]): void {
  for (let i = picked.length - 1; i > 0; i--) {
    const j = Math.floor(world.secret() * (i + 1));
    [picked[i], picked[j]] = [picked[j]!, picked[i]!];
  }
}

/** 함께 하는 사람 수에 따른 적 배율 (사람이 늘면 적도 는다: 우리 게임의 규칙) */
const coopOf = (alive: number): number => 0.6 + 0.4 * alive;

/** 이만큼 멀어진 적은 화면 바로 밖으로 다시 데려온다 (px. advance 의 적 이동) */
const RECALL_DIST = 520;

/**
 * 적 하나를 낸다. 위치는 보이는 난수로: 살아 있는 사람 중 하나의 둘레 300~360px (화면 바로 밖).
 * 체력은 그 사람의 저주(바로 적용)와, HP x Level 인 적이면 그 사람의 레벨을 곱한다. 속도는 이번 분의 저주.
 * 졸개는 7분부터 1분마다 질겨진다 (mobGrowth). 보스는 나온 뒤에 부르는 쪽이 고친다 (후반 보스, 전면 장애).
 * hazards.ts 와 finale.ts 도 이것으로 적을 낸다
 */
export function spawnEnemy(world: World, type: EnemyId, anchor: Player, x?: number, y?: number): Enemy {
  const def = EN[type];
  const yolo = isYoloBoss(anchor, type);
  if (x === undefined || y === undefined) {
    const a = world.rng() * Math.PI * 2;
    const d = 300 + world.rng() * 60;
    x = anchor.x + Math.cos(a) * d;
    y = anchor.y + Math.sin(a) * d;
  }
  const hp =
    def.hp * (def.lvHp ? anchor.level : 1) * curseOf(anchor) * (type === 'monday' ? 1 : STAGES[world.stage].hpMul) * (def.boss ? (yolo ? ADR_NUMBERS.yolo.bossHp : 1) : mobGrowth(world));
  // 없는 칸도 undefined 로 적어 둔다: 적마다 가진 칸이 다르면(보스의 상자, 생각하는 적, 한 번 맞은 적) 틱마다 수천 번 읽는 자리가 느려진다 (서버 CPU)
  const e: Enemy = {
    id: world.nextId++,
    type,
    x,
    y,
    hp,
    maxHp: hp,
    spd: world.waveCurse,
    frozen: 0,
    kbTaken: def.kb,
    resFreeze: def.resFreeze,
    kbTime: 0,
    kbMult: 0,
    vx: 0,
    vy: 0,
    life: 0,
    chest: undefined,
    yolo: yolo ? true : undefined,
    brain: brainFor(world, type),
    phase: undefined,
    immune: undefined,
    lock: undefined,
    hit: false,
    dmgTick: 0,
    critTick: false,
  };
  world.enemies.push(e);
  return e;
}

/** 졸개의 체력이 늘어나기 시작하는 분 */
const GROWTH_FROM = 7;
/** 지금 나오는 졸개의 체력 배율: 7분부터 1분마다 StageDef.growth 씩 (조금씩 이어서 는다). 적의 수를 늘리지 않고 후반을 어렵게 한다 (서버 CPU) */
export const mobGrowth = (world: World): number => 1 + STAGES[world.stage].growth * Math.max(0, world.time / 60 - GROWTH_FROM);

/** 웨이브의 보스를 낸다 (한 사람 곁에). hpMul: 보통 체력에 곱하는 값 */
function spawnBoss(world: World, alive: Player[], type: EnemyId, chest: ChestOdds, hpMul: number): void {
  const e = spawnEnemy(world, type, alive[Math.floor(world.rng() * alive.length)]!);
  e.hp = e.maxHp = e.hp * hpMul;
  e.chest = chest;
}

/** 후반(LATE_BOSS.from 분부터) 웨이브 보스의 체력 배율 */
const lateBossHp = (minute: number, type: EnemyId): number => (minute < LATE_BOSS.from ? 1 : type === 'monolith' || type === 'mainframe' ? LATE_BOSS.big : LATE_BOSS.hp);

/** 이 분의 이벤트를 예약한다 (분 시작 시각 + at, 그 뒤 delay 간격으로 repeat 번) */
function scheduleEvents(world: World, minute: number): void {
  for (const ev of STAGES[world.stage].waves[minute]?.events ?? []) {
    for (let k = 0; k < ev.repeat; k++) {
      world.pending.push({ kind: ev.kind, at: minute * 60 + ev.at + k * ev.delay, chance: ev.chance, count: ev.count, life: ev.life });
    }
  }
}

/**
 * 맵 이벤트 (뱀서의 Bat Swarm / Flower Wall 과 같은 규칙: 확률은 운으로 나누고 반복마다 따로 굴린다).
 * - swarm: 한 사람 옆에서 한 줄로 늘어선 버그 떼가 반대쪽으로 화면을 가로지른다 (쫓지 않는다, 6초 뒤 사라진다)
 * - ring: 한 사람 둘레에 깨지는 테스트가 원을 이루고 천천히 좁혀 온다
 */
function runEvent(world: World, ev: PendingEvent, alive: Player[], capAll: number): void {
  const anchor = alive[Math.floor(world.rng() * alive.length)]!;
  const luck = alive.reduce((sum, p) => sum + luckOf(p), 0) / alive.length;
  if (world.rng() >= ev.chance / luck) return;
  const room = Math.max(0, capAll - world.enemies.length);
  const n = Math.min(room, Math.round(ev.count * coopOf(alive.length)));
  if (ev.kind === 'ring') {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      spawnEnemy(world, 'flaky_test', anchor, anchor.x + Math.cos(a) * 260, anchor.y + Math.sin(a) * 260).life = ev.life;
    }
    return;
  }
  const a = world.rng() * Math.PI * 2;
  const dirX = -Math.cos(a);
  const dirY = -Math.sin(a);
  const swarmType = STAGES[world.stage].swarm;
  const sp = ENEMIES[swarmType].speed;
  for (let i = 0; i < n; i++) {
    // 떼의 가운데가 그 사람을 지나가도록, 진행 방향에 수직으로 늘어선다 (조금씩 흩어진다)
    const off = (i - (n - 1) / 2) * 9 + (world.rng() - 0.5) * 12;
    const back = world.rng() * 40;
    const e = spawnEnemy(
      world,
      swarmType,
      anchor,
      anchor.x + Math.cos(a) * (340 + back) - dirY * off,
      anchor.y + Math.sin(a) * (340 + back) + dirX * off,
    );
    e.vx = dirX * sp;
    e.vy = dirY * sp;
    e.life = ev.life;
  }
}

/**
 * 적 스폰 (뱀서 웨이브 규칙). 1분에 웨이브 하나 (STAGE).
 * - 웨이브가 바뀌면: 이번 분의 저주를 정하고, 보스를 내고(웨이브 표의 것과 더 오는 것), 이벤트를 예약한다
 * - interval/저주 초마다: 살아 있는 적이 최소×저주보다 적으면 최소까지 한꺼번에 채우고, 아니면 종류마다 한 마리씩
 * - 살아 있는 적이 300 이상이면 주기적인 스폰은 멈춘다. 보스·이벤트는 500 까지 (사람 수와 상관없이 같다)
 * - 28분부터 전면 장애와 싸우는 동안에는 다른 보스가 오지 않고 졸개도 덜 나온다 (finale.ts)
 * - 못 이기고 30분이 되면 모든 적과 예고 공격이 사라지고, MONDAY_GRACE 초 뒤부터 1분마다 '월요일 아침'이 하나씩 온다
 */
function spawnEnemies(world: World, alive: Player[], dt: number): void {
  // 상한은 사람 수와 상관없이 같다 (무료 서버의 CPU). 사람이 늘면 최소 수와 한 번에 나오는 수만 늘어난다
  const coop = coopOf(alive.length);
  const capRegular = MAX_ENEMIES_REGULAR;
  const capAll = MAX_ENEMIES_ALL;
  if (world.time >= STAGE_TIME) {
    if (!world.overtime) {
      world.overtime = true;
      world.enemies = [];
      world.pending = [];
      world.items = world.items.filter((it) => it.kind !== 'cause');
      dropHazards(world, () => true);
      world.reaperCd = MONDAY_GRACE;
    } else world.reaperCd -= dt;
    if (world.reaperCd <= 1e-9) {
      world.reaperCd += 60;
      spawnEnemy(world, 'monday', alive[Math.floor(world.rng() * alive.length)]!);
    }
    return;
  }
  const waves = STAGES[world.stage].waves;
  const minute = Math.min(waves.length - 1, Math.floor(world.time / 60));
  const wave = waves[minute]!;
  const finale = finaleWave(world);
  if (minute !== world.wave) {
    world.wave = minute;
    // 저주의 속도·수·빈도는 다음 분부터 적용된다 (뱀서 Curse). 체력은 나올 때 그 사람의 저주로 바로 적용된다
    world.waveCurse = alive.reduce((sum, p) => sum + curseOf(p), 0) / alive.length;
    world.spawnCd = 0;
    if (world.time < FINALE_TIME) {
      if (wave.boss && world.enemies.length < capAll) spawnBoss(world, alive, wave.boss.type, wave.boss.chest, lateBossHp(minute, wave.boss.type));
      for (const b of STAGES[world.stage].extraBosses) if (b.minute === minute && world.enemies.length < capAll) spawnBoss(world, alive, b.type, b.chest, b.hpMul);
    }
    scheduleEvents(world, minute);
  }
  if (world.pending.length > 0) {
    const due = world.pending.filter((ev) => ev.at <= world.time);
    if (due.length > 0) {
      world.pending = world.pending.filter((ev) => ev.at > world.time);
      for (const ev of due) runEvent(world, ev, alive, capAll);
    }
  }
  world.spawnCd -= dt;
  // 시작 직후에는 천천히 (OPENING_TIME)
  const opening = world.time < OPENING_TIME ? OPENING_START + (1 - OPENING_START) * (world.time / OPENING_TIME) : 1;
  while (world.spawnCd <= 0) {
    world.spawnCd += wave.interval / world.waveCurse / opening;
    if (world.enemies.length >= capRegular) continue;
    const quota = Math.round(wave.min * world.waveCurse * coop * opening * (finale ? FINALE.mobs : 1));
    // 결전 중에는 최소를 조금 넘으면 더 내지 않는다 (종류마다 한 마리씩 계속 나오면 금방 300마리가 되어 줄인 뜻이 없다)
    if (finale && world.enemies.length >= quota * 1.2) continue;
    const pickType = (): EnemyId => wave.types[Math.floor(world.rng() * wave.types.length)]!;
    const anchorOf = (): Player => alive[Math.floor(world.rng() * alive.length)]!;
    if (world.enemies.length < quota) {
      const n = Math.min(quota, capRegular) - world.enemies.length;
      for (let i = 0; i < n; i++) spawnEnemy(world, pickType(), anchorOf());
    } else {
      // 최소를 넘었으면 종류마다 한 마리씩 (함께 하면 그만큼 더)
      for (const type of wave.types) {
        const n = Math.floor(coop) + (world.rng() < coop - Math.floor(coop) ? 1 : 0);
        for (let i = 0; i < n && world.enemies.length < capRegular; i++) spawnEnemy(world, type, anchorOf());
      }
    }
  }
}

export function step(world: World, dt: number): void {
  advance(world, dt);
  // 틱 도중에 바뀐 입력의 몫은 이번 틱에만 쓴다 (월드가 멈춰 있어 쓰지 않았더라도 다음 틱으로 넘기지 않는다)
  for (const p of world.players.values()) {
    p.part = 0;
    p.preX = 0;
    p.preY = 0;
  }
}

/** 첫 선물: 경험치 1짜리 6개를 56px 부터 14px 마다, 좌우로 10px 씩 엇갈려 놓는다 (첫 레벨업에 5 가 든다) */
const GIFT = { gems: 6, from: 56, step: 14, zigzag: 10 };

/**
 * 첫 선물 (1.2.0): 판이 움직이기 시작한 첫 틱에 한 번, 시작 자리 옆에 작은 경험치를 한 줄로 놓는다. 주우러 가면 바로 첫 레벨업을 본다.
 * 사람마다 한 줄: 첫 사람은 오른쪽, 함께 하면 왼쪽·아래·위로 저마다 다른 쪽이라 서로의 것을 줍지 않는다. 난수를 쓰지 않는다
 */
function startGift(world: World, alive: readonly Player[]): void {
  const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
  alive.forEach((p, k) => {
    const [ux, uy] = sides[k % sides.length]!;
    for (let i = 0; i < GIFT.gems; i++) {
      const along = GIFT.from + i * GIFT.step;
      const off = i % 2 === 0 ? -GIFT.zigzag : GIFT.zigzag;
      world.gems.push(newGem(world, p.x + ux * along - uy * off, p.y + uy * along + ux * off, 1));
    }
  });
}

/**
 * 한 틱의 차례 (hazards, finale, adr, ticket, raise 의 함수가 이 차례를 믿는다: 바꾸면 그 파일들의 설명과 테스트를 함께 본다).
 * 고르는 시간·상자 창 → 멈춤 확인 → 30:00 의 끝 → 아이템 놓기 → 이동 → 스폰(웨이브, 따로 내는 적, 결전) → 적 이동과 생각 →
 * 장애 알림과 위험 구역의 판정 → 피해 적용 → 적끼리 밀어내기 → 결정(ADR)의 한 틱 → 무기 → 경험치 → 아이템 줍기 → 티켓 → 살리기 → 결정 묻기
 */
function advance(world: World, dt: number): void {
  world.stepped = false;
  if (world.over) return;
  const players = [...world.players.values()];

  for (const p of players) {
    // 상자 창을 보는 동안에는 고르는 시간이 흐르지 않는다 (선택지는 창이 닫힌 뒤에 보여 준다)
    if (p.opening > 0) {
      if (p.opening > dt + 1e-9) p.opening -= dt;
      else closeChest(world, p.id);
      continue;
    }
    if (!p.offers) continue;
    p.offerTimer += dt;
    if (p.offerTimer >= OFFER_TIMEOUT) pickOffer(world, p.id, 0, true);
  }

  const alive = players.filter((p) => p.alive);
  if (alive.length === 0) {
    if (players.length > 0) {
      world.over = true;
      world.events.push({ type: 'over' });
    }
    return;
  }

  // 살아있는 모든 플레이어가 고르는 중이거나 상자 창을 보고 있으면 월드 정지 (솔로에서는 익숙한 '일시정지' 느낌)
  world.paused = alive.every((p) => p.offers !== null || p.opening > 0);
  if (world.paused) return;

  world.tick++;
  world.stepped = true;
  // 누적 덧셈 대신 틱에서 계산: 오차가 쌓이지 않고, 클라이언트가 tick 만으로 같은 시간을 구할 수 있다 (러버덕 각도)
  world.time = world.tick * dt;
  // 전면 장애를 이긴 판은 30:00 의 이 틱에 끝난다 (그 틱에는 아무도 다치지 않는다)
  if (endWon(world)) return;
  if (world.tick === 1) startGift(world, alive);
  world.healCd -= dt;
  if (world.gone.length > 0) world.gone = world.gone.filter((g) => world.tick - g.tick < 200);
  if (world.fallen.length > 0) world.fallen = world.fallen.filter((f) => world.tick - f.tick < 40);

  // 필드 아이템: 수명이 다한 것을 치우고, 때가 되면 하나 놓는다 (가득 차 있으면 이번 차례는 건너뛴다)
  if (world.items.length > 0) {
    for (const it of world.items) it.ttl -= dt;
    world.items = world.items.filter((it) => it.ttl > 0);
  }
  world.itemCd -= dt;
  if (world.itemCd <= 0) {
    world.itemCd = fieldItemDelay(world.secret);
    if (world.items.filter(isRegularItem).length < MAX_FIELD_ITEMS) spawnFieldItem(world, alive);
  }
  // 자석: 다른 필드 아이템과 따로 센다 (맵에 이미 MAX_MAGNETS 개 있으면 이번 차례는 건너뛴다)
  world.magnetCd -= dt;
  if (world.magnetCd <= 0) {
    world.magnetCd = magnetDelay(world.secret);
    if (world.items.filter((it) => it.kind === 'magnet').length < MAX_MAGNETS) spawnFieldItem(world, alive, 'magnet');
  }
  for (const p of players) {
    if (p.shield > 0) p.shield = Math.max(0, p.shield - dt);
    if (p.iframe > 0) p.iframe = Math.max(0, p.iframe - dt);
  }

  // 선택 중인 플레이어는 이동/피격/공격 없음
  const active = alive.filter((p) => p.offers === null);
  // 함께 하기에서 고르느라 서 있는 사람. 혼자면 고르는 동안 월드가 멈추므로 여기까지 오지 않는다 (늘 비어 있다)
  const choosing = alive.filter((p) => p.offers !== null);

  for (const p of active) {
    // 워라밸: 가만히 있어도 조금씩 찬다
    const regen = recoveryOf(p);
    if (regen > 0) p.hp = Math.min(maxHpOf(p), p.hp + regen * dt);
    const sp = moveSpeedOf(p);
    p.x += (p.preX + p.dx * (1 - p.part)) * sp * dt;
    p.y += (p.preY + p.dy * (1 - p.part)) * sp * dt;
    if (p.held < 255) p.held++;
    if (p.dx !== 0 || p.dy !== 0) {
      const len = Math.hypot(p.dx, p.dy);
      p.fx = p.dx / len;
      p.fy = p.dy / len;
      if (Math.abs(p.fx) >= 0.3) p.face = p.fx < 0 ? -1 : 1;
    }
  }

  // 관전 시점: 쓰러졌거나 관전으로 들어온 사람은 입력으로 시점만 움직인다 (몸·묘비는 그대로, 월드에는 영향 없음).
  // 가장 가까운 살아 있는 동료에게서 SPECTATOR_LEASH 보다 멀어질 수 없다.
  for (const p of players) {
    if (p.alive) {
      p.camX = p.x;
      p.camY = p.y;
      continue;
    }
    p.camX += p.dx * SPECTATOR_SPEED * dt;
    p.camY += p.dy * SPECTATOR_SPEED * dt;
    let best = Infinity;
    let tx = p.camX;
    let ty = p.camY;
    for (const q of alive) {
      const d2 = (q.x - p.camX) ** 2 + (q.y - p.camY) ** 2;
      if (d2 < best) {
        best = d2;
        tx = q.x;
        ty = q.y;
      }
    }
    const dist = Math.sqrt(best);
    if (dist > SPECTATOR_LEASH && Number.isFinite(dist)) {
      const pull = Math.min(dist - SPECTATOR_LEASH, SPECTATOR_PULL * dt);
      p.camX += ((tx - p.camX) / dist) * pull;
      p.camY += ((ty - p.camY) / dist) * pull;
    }
  }

  spawnEnemies(world, alive, dt);
  spawnThreats(world, alive, dt);
  tickFinale(world, alive, dt);

  // 적 이동 + 접촉. 접촉 피해는 한 대씩: 닿아 있는 적(과 위험 구역) 가운데 가장 센 공격 하나를 맞고, 잠깐(0.24초) 무적이 된다 (뱀서)
  const strongest = new Map<Player, Blow>();
  for (const e of world.enemies) {
    const def = EN[e.type];
    e.hit = false;
    e.dmgTick = 0;
    e.critTick = false;
    // 이벤트로 나온 적(버그 떼, 포위): 수명이 다하면 경험치 없이 사라진다
    if (e.life > 0) {
      e.life -= dt;
      if (e.life <= 0) {
        e.hp = 0;
        continue;
      }
    }
    // 얼어 있는 버그는 움직이지도 때리지도 못한다
    if (e.frozen > 0) {
      if (e.brain) interrupt(world, e);
      e.frozen = Math.max(0, e.frozen - dt);
      continue;
    }
    let target: Player | null = null;
    let best = Infinity;
    for (const p of active) {
      const d = (p.x - e.x) ** 2 + (p.y - e.y) ** 2;
      if (d < best) {
        best = d;
        target = p;
      }
    }
    if (!target) continue;
    const dist = Math.sqrt(best) || 1;
    const reach = def.r + PLAYER_RADIUS;
    let touching: boolean;
    if (def.fixed) {
      // 한 방향으로 아주 빠르게 지나간다: 이번 틱에 지나간 선분이 플레이어에 닿았는지로 본다 (한 틱에 건너뛰지 않게)
      const x0 = e.x;
      const y0 = e.y;
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      touching = segmentDist(target.x, target.y, x0, y0, e.x, e.y) < reach;
    } else if (e.brain && think(world, e, target, dist)) {
      // 공격을 준비하거나 돌진하는 중이다: 걷지도 닿지도 않는다 (자리는 think 가 옮겼다)
      continue;
    } else {
      // 너무 멀어진 적은 화면 바로 밖으로 다시 데려온다 (맵이 무한이므로. 보스도 체력을 그대로 가지고 돌아온다).
      // 이벤트로 나온 적은 데려오지 않는다 (수명이 다하면 사라진다).
      // 고르는 중인 사람 곁에 있는 적은 멀어진 것이 아니다: 그대로 걷게 둔다. 쫓는 대상은 고르지 않는 사람뿐이라,
      // 이것이 없으면 동료가 레벨업을 고르는 순간 그 둘레의 적이 모두 멀리 있는 나에게 한 틱 만에 옮겨 왔다
      if (dist > RECALL_DIST && e.life <= 0 && !choosing.some((q) => (q.x - e.x) ** 2 + (q.y - e.y) ** 2 <= RECALL_DIST ** 2)) {
        const a = world.rng() * Math.PI * 2;
        e.x = target.x + Math.cos(a) * 320;
        e.y = target.y + Math.sin(a) * 320;
        continue;
      }
      // 넉백: 남은 넉백 시간만큼 거꾸로 (배율만큼) 움직인다. 배율이 음수면(사신) 오히려 끌려온다.
      // 끌려오는 것은 걷는 것보다 느려지지 않는다: 넉백이 작은 무기(0.1)로 자꾸 맞혀 사신을 늦추지 못하게
      let step = def.speed * e.spd * dt;
      if (e.kbTime > 0) {
        const kt = Math.min(dt, e.kbTime);
        const kb = def.speed * e.spd * (dt - kt) - def.speed * e.spd * kt * e.kbMult;
        step = e.kbMult < 0 ? Math.max(step, kb) : kb;
        e.kbTime -= kt;
      }
      // 빠른 적(사신 등)이 한 틱에 플레이어를 지나쳐 버리지 않게, 닿는 거리 안쪽까지만 다가간다
      step = Math.min(step, Math.max(0, dist - reach * 0.5));
      e.x += ((target.x - e.x) / dist) * step;
      e.y += ((target.y - e.y) / dist) * step;
      touching = Math.hypot(target.x - e.x, target.y - e.y) < reach;
    }
    if (touching) strike(strongest, target, def.power, e.type, 'touch');
  }
  tickAlerts(world, active, dt);
  runHazards(world, active, strongest);
  for (const [target, blow] of strongest) {
    // 되살아난 직후(shield)와 무적 시간(iframe) 동안에는 맞지 않는다
    if (target.shield > 0 || target.iframe > 0) continue;
    target.iframe = hitInvuln(world);
    // 2단계 인증 방패가 있으면 피해 대신 하나를 쓰고 더 오래 무적이 된다. 이어서 도는 무기 차례에 둘레로 반격한다 (runWeapons)
    if (target.charges > 0) {
      target.charges--;
      target.iframe = Math.max(target.iframe, effectiveStats(target, shieldWeapon(target)).dur);
      target.parry = true;
      continue;
    }
    const hurt = hitDamage(target, blow.power);
    noteHurt(world, target, blow, Math.min(hurt, target.hp));
    adrHurt(target);
    target.hp -= hurt;
    if (target.hp <= 0) {
      if (target.revives > 0) {
        revive(world, target);
      } else {
        target.hp = 0;
        target.alive = false;
        target.dx = 0;
        target.dy = 0;
        // 동료가 살려도 걸은 시간(스프린트, 해커톤, 애자일)은 처음부터다. 안 맞은 시간은 위의 adrHurt 가 이미 지웠다
        target.moveTime = 0;
        target.adrState.walk = 0;
        target.adrState.still = 0;
      }
    }
  }
  world.enemies = world.enemies.filter((e) => e.hp > 0);

  // 적끼리 살짝 밀어내기 (공간 격자로 가까운 것끼리만 본다). 적이 300 마리까지 몰리면 틱에서 가장 무거운 일이라
  // 두 틱에 한 번만 한다 (화면에서는 차이가 거의 없다). 짝마다 한 번만 보도록 id 를 먼저 비교해서 거리 계산을 반으로 줄인다
  if (world.tick % 2 === 0) {
    const sep = new Grid(world.enemies);
    for (const a of world.enemies) {
      const ra = EN[a.type].r;
      // 후보는 밀기 전 자리(ax, ay)로 거르고, 실제로 미는 양은 지금 자리로 잰다
      const ax = a.x;
      const ay = a.y;
      sep.candidates(ax, ay, ra, (b) => {
        if (b.id <= a.id || b.hp <= 0) return;
        const min = ra + EN[b.type].r;
        if ((b.x - ax) ** 2 + (b.y - ay) ** 2 > min * min) return;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min || d2 === 0) return;
        const d = Math.sqrt(d2);
        const push = ((min - d) / d) * 0.25;
        a.x -= dx * push;
        a.y -= dy * push;
        b.x += dx * push;
        b.y += dy * push;
      });
    }
  }

  // 무기 · 투사체 · 바닥 영역 (밀어낸 뒤의 자리로 격자를 만든다)
  const grid = new Grid(world.enemies);
  tickAdr(world, grid, active, dt);
  for (const p of active) if (p.alive) runWeapons(world, grid, p, dt);
  updateShots(world, grid, dt);
  updateZones(world, grid, dt);
  world.enemies = world.enemies.filter((e) => e.hp > 0);

  // 경험치(커밋): 획득 범위에 들어오면 그 플레이어에게 끌려가고, 닿으면 획득한다.
  // 범위는 예전의 "즉시 획득" 범위와 같다. 한번 끌리기 시작한 것은 범위를 벗어나도 계속 따라온다.
  const pullers = active.filter((p) => p.alive);
  // 경험치가 400 개까지 있으므로 획득 범위는 한 사람에 한 번만 계산한다
  const pullR2 = pullers.map((q) => pickupOf(q) ** 2);
  const gains = new Map<Player, number>();
  world.gems = world.gems.filter((g) => {
    let p = g.to === undefined ? undefined : world.players.get(g.to);
    // rm -rf·자석이 끈 것은 주인이 고르는 동안 그 자리에서 기다린다 (쓰러지거나 나가면 놓는다)
    if (p && g.hold && p.alive && p.offers !== null) return true;
    // 끌던 사람이 쓰러졌거나, 나갔거나, 레벨업 선택 중이면 놓는다 (선택 중에는 예전에도 줍지 못했다)
    if (p && (!p.alive || p.offers !== null)) p = undefined;
    if (!p) {
      g.to = undefined;
      g.sp = undefined;
      g.hold = undefined;
      let best = Infinity;
      for (let i = 0; i < pullers.length; i++) {
        const q = pullers[i]!;
        const d2 = (g.x - q.x) ** 2 + (g.y - q.y) ** 2;
        if (d2 <= pullR2[i]! && d2 < best) {
          best = d2;
          p = q;
        }
      }
      if (!p) return true;
      g.to = p.id;
      g.sp = GEM_PULL_SPEED;
    }
    const dx = p.x - g.x;
    const dy = p.y - g.y;
    const dist = Math.hypot(dx, dy);
    const sp = g.sp ?? GEM_PULL_SPEED;
    const move = sp * dt;
    if (dist <= move + GEM_CONTACT) {
      gains.set(p, (gains.get(p) ?? 0) + g.v);
      adrGem(p);
      return false;
    }
    g.x += (dx / dist) * move;
    g.y += (dy / dist) * move;
    g.sp = Math.min(GEM_PULL_MAX, sp + GEM_PULL_ACCEL * dt);
    return true;
  });
  for (const [p, gained] of gains) {
    // 사이드 프로젝트(와 20·40 레벨의 보너스): 같은 경험치를 주워도 더 많이 오른다. 소수도 그대로 쌓인다
    p.xp += gained * growthOf(p);
    checkLevelUp(world, p);
  }
  // 이긴 장면 동안 미룬 레벨업 (그 뒤로 경험치를 더 줍지 않아도 뜨게). 이미 올릴 것이 없으면 아무 일도 없다
  if (world.solo && world.outageDown !== null) for (const p of pullers) if (p.alive) checkLevelUp(world, p);

  // 필드 아이템: 획득 범위 안에 들어온 사람 중 가장 가까운(그리고 그것을 주울 수 있는) 사람이 갖는다
  if (world.items.length > 0) {
    world.items = world.items.filter((it) => {
      if (it.kind === 'cause' && !causeReady(world)) return true;
      let who: Player | null = null;
      let best = Infinity;
      for (const p of pullers) {
        // 이번 틱에 쓰러졌거나, 방금 다른 아이템으로 레벨업 선택이나 상자 창에 들어간 사람은 제외 (창이 겹치지 않는다: 남은 것은 다음에 줍는다)
        if (!p.alive || p.offers !== null || p.opening > 0 || !canTake(p, it.kind)) continue;
        const d2 = (it.x - p.x) ** 2 + (it.y - p.y) ** 2;
        // 보물상자는 끌려오지 않는다: 직접 닿아야 연다 (뱀서). 결전의 원인도 같다
        const reach = it.kind === 'chest' ? CHEST_REACH : it.kind === 'cause' ? CAUSE_REACH : pickupOf(p);
        if (d2 <= reach ** 2 && d2 < best) {
          best = d2;
          who = p;
        }
      }
      if (!who) return true;
      takeItem(world, who, it);
      return false;
    });
  }

  for (const p of active) {
    if (!p.alive) continue;
    const r2 = pickupOf(p) ** 2;
    // 회복 아이템: 체력이 가득이면 줍지 않고 남겨 둔다
    // 화면에 보이는 체력(올림) 기준: 99.6 처럼 화면에는 가득으로 보일 때 아이템을 써 버리지 않는다
    const maxHp = Math.ceil(maxHpOf(p));
    if (Math.ceil(p.hp) < maxHp && world.heals.length > 0) {
      world.heals = world.heals.filter((h) => {
        if (Math.ceil(p.hp) >= maxHp || (h.x - p.x) ** 2 + (h.y - p.y) ** 2 > r2) return true;
        heal(p);
        return false;
      });
    }
  }

  tickTicket(world, active, dt);
  tickRaise(world, players, dt);
  askAdr(world, players);
}

const r1 = (n: number): number => Math.round(n * 10) / 10;
/** 점 (px, py) 에서 선분 (ax, ay)-(bx, by) 까지의 거리 */
function segmentDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / len2)) : 0;
  return Math.hypot(px - (ax + vx * t), py - (ay + vy * t));
}

/** 소환물의 통신 번호 (스냅샷마다 찾지 않게) */
const PETS = ['monitoring', 'canary', 'night_owl'] as const;
const PET_NO = { monitoring: SHOT_KINDS.indexOf('watch'), canary: SHOT_KINDS.indexOf('canary'), night_owl: SHOT_KINDS.indexOf('owl') };
/** 적과 투사체 종류의 통신 번호. 스냅샷마다 적 수백 마리의 번호를 목록에서 찾지 않게 미리 만들어 둔다 (서버 CPU) */
const ENEMY_NO = new Map<EnemyId, number>(ENEMY_IDS.map((id, i) => [id, i]));
const SHOT_NO = new Map<ShotKind, number>(SHOT_KINDS.map((kind, i) => [kind, i]));

/** 예고 공격을 보내는 가장 먼 거리 (시점에서 놓인 자리까지, px): 스냅샷에 실을 수 있는 자리(±1023px, codec.ts 의 HAZARD_BITS)보다 가깝게 */
const HAZARD_FAR = 1000;

/** 화면에 보일 피해 숫자 (정수, 1 이상. 아주 큰 값은 자른다: 한 바이트 남짓으로 보내려고) */
const dmgShown = (d: number | undefined): number => Math.max(1, Math.min(99999, Math.round(d ?? 0)));

/** 보물상자를 열 수 있는 거리 (몸이 닿을 때) */
const CHEST_REACH = 14;
/** 경험치 색 단계 (뱀서): 2 이하 파랑, 9 이하 초록, 그 위는 금빛 */
export const gemTier = (v: number): 0 | 1 | 2 => (v <= 2 ? 0 : v <= 9 ? 1 : 2);

type Row<K extends 'p' | 'e' | 's' | 'g'> = Snapshot[K][number];

/**
 * 같은 순간의 스냅샷을 여러 사람에게 만들 때 함께 쓰는 줄들. 화면에 보이는 것은 대부분 서로 같은데 사람마다 새로 만들면 넷이 할 때 네 배의 일이 된다.
 * 줄은 받는 사람과 상관없는 값만 담고, 만든 뒤에는 아무도 고치지 않는다. 월드가 조금이라도 바뀌면(다음 틱, 고르기) 새로 만들어야 한다.
 * e, s, g 는 world 의 같은 자리의 것이고, 누군가에게 보일 때 처음 만든다. pets 는 산 사람의 소환물이다 (투사체처럼 보낸다)
 */
export interface SnapshotRows {
  p: Row<'p'>[];
  pets: Row<'s'>[];
  e: (Row<'e'> | undefined)[];
  s: (Row<'s'> | undefined)[];
  g: (Row<'g'> | undefined)[];
}

export function snapshotRows(world: World): SnapshotRows {
  const rows: SnapshotRows = { p: [], pets: [], e: [], s: [], g: [] };
  for (const p of world.players.values()) {
    // 몸이 없는 사람(관전으로 합류)은 보내지 않는다: 그릴 것이 없다
    if (p.body) rows.p.push(playerRow(world, p));
    // 카나리아·부엉이·감시 새: 서버에서는 위치만 계산하는 것이라 world.shots 에 없다
    // (24시간 모니터링은 감시 새 한 마리만 보낸다. 재료였던 두 새는 진화하면 없어진다)
    if (!p.alive) continue;
    for (const w of PETS) {
      const id = p.pets[w];
      if (id === undefined || lv(p, w) === 0) continue;
      const [x, y] = petPosition(world, p, w);
      rows.pets.push([id, PET_NO[w], x, y, w === 'monitoring' ? 1 : 0]);
    }
  }
  return rows;
}

function playerRow(world: World, p: Player): Row<'p'> {
  const ducks = duckState(p);
  return [
    p.id,
    r1(p.x),
    r1(p.y),
    p.face,
    p.alive ? 1 : 0,
    Math.round((p.hp / maxHpOf(p)) * 100),
    ducks.n,
    p.alive && p.shield > 0 ? 1 : 0,
    ducks.radius,
    Math.round(ducks.speed * 10),
    auraRadius(p),
    p.alive ? p.charges : 0,
    p.alive && p.iframe > 0 ? 1 : 0,
    raiseGauge(world, p),
  ];
}

// 적·투사체·경험치의 자리는 반올림하지 않고 그대로 둔다: 부호화할 때(codec.ts) 1/4 픽셀 격자로 한 번만 반올림한다
const enemyRow = (e: Enemy): Row<'e'> => [e.id, ENEMY_NO.get(e.type)!, e.x, e.y, e.hit ? 1 : 0, e.frozen > 0 ? 1 : 0, e.hit ? dmgShown(e.dmgTick) : 0, e.hit && e.critTick ? 1 : 0];
const shotRow = (s: Shot): Row<'s'> => [s.id, SHOT_NO.get(s.kind)!, s.x, s.y, evolutionOf(s.w) ? 1 : 0];
const gemRow = (g: Gem): Row<'g'> => [g.id, g.x, g.y, gemTier(g.v)];

/**
 * 플레이어 한 명 시점의 스냅샷. 관심 영역(VIEW_RADIUS) 밖의 정보는 포함하지 않는다.
 * zonesAfter: 이 틱 뒤에 생긴 바닥 영역만 싣는다. 방은 연결마다 마지막으로 보낸 틱을 넘겨, 영역이 한 번씩만 가게 한다.
 * 주지 않으면 이번 틱에 새로 생긴 것만 (월드가 멈춰 틱이 그대로면 아무것도).
 * hazardsSeen: 이미 보낸 위험 구역의 id. 영역과 달리 틱으로 거르지 않는다: 걸어 들어와 가까워진 사람도 그때 받아야 한다.
 * 주지 않으면 가까운 것 모두. 여기에 더하는 것은 보낸 뒤에 방이 한다 (room.ts).
 * rows: 같은 순간에 여러 사람에게 만들 때 함께 쓰는 줄들 (snapshotRows). 주지 않으면 새로 만든다
 */
export function buildSnapshot(world: World, pid: number, zonesAfter?: number, hazardsSeen?: ReadonlySet<number>, rows: SnapshotRows = snapshotRows(world)): Snapshot | null {
  const me = world.players.get(pid);
  if (!me) return null;
  const v2 = VIEW_RADIUS * VIEW_RADIUS;
  // 관심 영역의 중심: 살아 있으면 캐릭터, 관전 중이면 관전 시점
  const cx = me.alive ? me.x : me.camX;
  const cy = me.alive ? me.y : me.camY;
  const snap: Snapshot = {
    t: 'snap',
    tick: world.tick,
    time: shownTime(world.time),
    paused: world.paused,
    view: [r1(cx), r1(cy)],
    // 입력 번호와 도착한 때는 연결이 아는 값이라 방(room.ts)이 채운다
    ack: 0,
    ackTicks: me.held,
    ackPhase: 0,
    me: {
      id: me.id,
      hp: Math.ceil(me.hp),
      maxHp: Math.ceil(maxHpOf(me)),
      // 경험치는 소수(0.5 단위 등)일 수 있다. 화면의 막대에만 쓰므로 정수로 보낸다
      xp: Math.floor(me.xp),
      xpNext: Math.ceil(me.xpNext),
      level: me.level,
      kills: me.kills,
      alive: me.alive,
      revives: me.revives,
      overtimePay: me.overtimePay,
      up: me.up,
      adr: me.adr,
    },
    // 같은 방의 플레이어는 멀리 있어도 보낸다 (아군 위치는 숨길 정보가 아니고, 미니맵에서 서로를 찾을 수 있어야 한다)
    p: rows.p,
    e: [],
    s: [],
    z: [],
    zr: [],
    d: [],
    k: [],
    b: [],
    g: [],
    h: [],
    i: [],
  };
  const ev2 = ENEMY_VIEW_RADIUS * ENEMY_VIEW_RADIUS;
  for (let i = 0; i < world.enemies.length; i++) {
    const e = world.enemies[i]!;
    const d2 = (e.x - cx) ** 2 + (e.y - cy) ** 2;
    // 전면 장애는 멀리 있어도 모두에게 보낸다 (한 마리뿐이다): 걸음이 느려 금방 멀어지는데, 그때마다 체력 막대가 사라지거나 쓰러진 것으로 보이지 않게
    if (d2 > (EN[e.type].boss ? v2 : ev2) && e.type !== 'outage') continue;
    snap.e.push((rows.e[i] ??= enemyRow(e)));
    // 보스 체력바: 남은 비율만 (올림: 조금이라도 남았으면 1 이상). 쓰러뜨릴 수 없는 월요일 아침은 뺀다 (전면 장애는 쓰러뜨릴 수 있다)
    if (EN[e.type].boss && (!EN[e.type].killRes || e.type === 'outage')) snap.b.push([e.id, Math.max(1, Math.min(100, Math.ceil((e.hp / (e.maxHp ?? e.hp)) * 100)))]);
  }
  for (let i = 0; i < world.shots.length; i++) {
    const s = world.shots[i]!;
    if ((s.x - cx) ** 2 + (s.y - cy) ** 2 <= v2) snap.s.push((rows.s[i] ??= shotRow(s)));
  }
  for (const pet of rows.pets) if ((pet[2] - cx) ** 2 + (pet[3] - cy) ** 2 <= v2) snap.s.push(pet);
  // 바닥 영역: 아직 보내지 않은 것 중 조금이라도 보이는 것 (크기만큼 넓게 본다). 한 번만, 남는 시간과 함께 보낸다
  const after = zonesAfter ?? (world.stepped ? world.tick - 1 : world.tick);
  for (const z of world.zones) {
    if (z.born <= after || z.ttl <= 0) continue;
    const reach = VIEW_RADIUS + z.r;
    if ((z.x - cx) ** 2 + (z.y - cy) ** 2 <= reach * reach) {
      snap.z.push([z.id, ZONE_KINDS.indexOf(z.kind), r1(z.x), r1(z.y), Math.round(z.r), z.aux, Math.min(255, Math.ceil(z.ttl * TICK_RATE)), evolutionOf(z.w) ? 1 : 0]);
    }
  }
  // 일찍 없어진 영역 (날아간 커밋): 영역처럼 한 번만 알린다
  for (const g of world.gone) if (g.tick > after) snap.zr.push(g.id);
  // 적의 예고 공격: 아직 보내지 않은 것 가운데 조금이라도 보일 수 있는 것 (길이와 크기만큼 넓게 본다)
  for (const h of world.hazards) {
    if (hazardsSeen?.has(h.id)) continue;
    const reach = Math.min(HAZARD_FAR, VIEW_RADIUS + h.r + h.len);
    if ((h.x - cx) ** 2 + (h.y - cy) ** 2 <= reach * reach) {
      snap.d.push([h.id, HAZARD_KINDS.indexOf(h.kind), h.x, h.y, h.r, h.a, h.len, h.ex, h.warn, h.live, h.by, world.tick - h.born]);
    }
  }
  // 방금 쓰러진 적의 마지막 피해 (화면 바로 바깥까지, 한 번만)
  for (const f of world.fallen) if (f.tick > after && (f.x - cx) ** 2 + (f.y - cy) ** 2 <= ev2) snap.k.push([f.id, dmgShown(f.dmg), f.crit ? 1 : 0]);
  // 경험치는 색 단계 순서로 싣는다 (화면에서 값이 큰 것이 위에 그려진다).
  // 경험치는 화면 바로 바깥(ENEMY_VIEW_RADIUS)까지만 보낸다: 땅에 400 개까지 쌓인다.
  // 일반 적과 같은 범위라, 화면이 스냅샷 중심보다 앞서 갈 때(움직이는 중) 화면 가장자리 몇 픽셀에서 늦게 보일 수 있다
  const tiers: [Snapshot['g'], Snapshot['g'], Snapshot['g']] = [snap.g, [], []];
  for (let i = 0; i < world.gems.length; i++) {
    const g = world.gems[i]!;
    if ((g.x - cx) ** 2 + (g.y - cy) ** 2 > ev2) continue;
    tiers[gemTier(g.v)].push((rows.g[i] ??= gemRow(g)));
  }
  for (const g of tiers[1]) snap.g.push(g);
  for (const g of tiers[2]) snap.g.push(g);
  for (const h of world.heals) if ((h.x - cx) ** 2 + (h.y - cy) ** 2 <= v2) snap.h.push([h.id, Math.round(h.x), Math.round(h.y)]);
  // 필드 아이템은 거리와 상관없이 모두에게 보낸다: 찾아가라고 놓는 것이라 숨길 정보가 아니다 (최대 MAX_FIELD_ITEMS + MAX_MAGNETS 개).
  // 보물상자는 미니맵 범위의 두 배 안의 것만 (보스는 가까이서 쓰러지므로 대개 그 안이다. 최대 MAX_CHESTS 개)
  const c2 = (VIEW_RADIUS * 2) ** 2;
  for (const it of world.items) if (it.kind !== 'chest' || (it.x - cx) ** 2 + (it.y - cy) ** 2 <= c2) snap.i.push([it.id, FIELD_ITEM_KINDS.indexOf(it.kind), r1(it.x), r1(it.y), it.ttl <= FIELD_ITEM_FADE ? 1 : 0]);
  return snap;
}

export { isWeapon };
