/**
 * 아키텍처 결정(ADR, 1.2.0): 2·5·12·20분에 세 장 중 하나를 골라 이번 판의 규칙을 바꾼다. 한 번 정하면 못 바꾸고, 같은 결정은 한 판에 한 번.
 *
 * 고르는 창은 레벨업과 같은 것을 쓴다: Player.offers 가 비어 있지 않으면(null 이 아니면) '고르는 중'이고, offerKind 가 무엇을 고르는지 말한다.
 * 결정을 고르는 동안 offers 는 빈 배열이고 카드는 adrOffers 에 있다 (강화 id 와 결정 id 가 한 배열에 섞이지 않게).
 *
 * 뼈대: 목록·수치·창을 여닫는 길(openAdr, takeAdr)이 있다. '2갈래' 라고 적힌 함수는 아직 아무 일도 하지 않는다:
 * 창은 저절로 뜨지 않고, 결정을 가지고 있어도 능력치가 바뀌지 않는다. 난수도 쓰지 않는다
 */
import type { Grid } from './combat';
import { WEAPON_SLOTS, type EnemyId, type UpgradeId, type WeaponId } from './content';
import { noteAdr } from './report';
import type { Enemy, Player, World } from './sim';
import type { HasUpgrades } from './stats';

/** 순서가 곧 통신에서 쓰는 번호다 (4비트, 16장까지): 뒤에만 붙인다. UPGRADE_IDS 와 겹치는 이름을 쓰지 않는다 */
export const ADR_IDS = ['micro', 'monorepo', 'legacy', 'pets', 'retry', 'event_queue', 'gc', 'agile', 'tdd', 'serverless', 'crunch', 'yolo'] as const;
export type AdrId = (typeof ADR_IDS)[number];
export const isAdr = (v: unknown): v is AdrId => typeof v === 'string' && (ADR_IDS as readonly string[]).includes(v);

export interface AdrDef {
  name: string;
  icon: string;
  /** 카드의 두 줄: 좋은 점과 대가 */
  good: string;
  cost: string;
  /** 이 가운데 하나라도 가지고 있으면 잘 맞는 카드다 (뽑힐 무게 ADR_FIT_WEIGHT 배). 비어 있으면 '아무 빌드나' 인 카드 */
  fits: readonly UpgradeId[];
}

/** 사내 동물 정책이 세게 하는 무기 (러버덕·카나리아·부엉이·고양이와 그 진화) */
export const ADR_PETS = ['rubber_duck', 'canary', 'night_owl', 'keyboard_cat', 'code_review', 'monitoring', 'wfh'] as const satisfies readonly WeaponId[];

export const ADRS: Record<AdrId, AdrDef> = {
  micro: { name: '마이크로서비스', icon: '🧩', good: '모든 무기의 개수 +1', cost: '모든 무기의 피해 -15%', fits: [] },
  monorepo: { name: '모노레포', icon: '🗄️', good: '모든 무기의 피해 +35%', cost: '무기를 3개까지만 가질 수 있어요', fits: [] },
  legacy: { name: '레거시 존중', icon: '🏺', good: '진화하지 않은 무기의 피해 +35%', cost: '진화한 무기에는 붙지 않아요', fits: [] },
  pets: { name: '사내 동물 정책', icon: '🐾', good: '동물 무기의 피해와 크기 +20%, 수 +1', cost: '다른 무기에는 붙지 않아요', fits: ADR_PETS },
  retry: { name: '재시도 정책', icon: '🔁', good: '무기의 관통 +2', cost: '날아가는 무기에만 붙어요', fits: ['console_log', 'regex', 'ai_agent', 'broadcast', 'multicast', 'debugger', 'grep_r', 'agi'] },
  event_queue: { name: '이벤트 큐', icon: '📨', good: '잡은 버그 열에 하나가 터져서 옆의 버그도 다쳐요', cost: '한꺼번에 8번까지만 터져요', fits: [] },
  gc: { name: '가비지 컬렉션', icon: '🗑️', good: '경험치를 60개 주울 때마다 물결이 퍼져요', cost: '줍지 않으면 아무 일도 없어요', fits: ['npm_install', 'side_project'] },
  agile: { name: '애자일', icon: '🚴', good: '쉬지 않고 걸으면 피해가 1초에 +4%, 최대 +30%', cost: '멈추면 처음부터', fits: ['coffee', 'sprint', 'hackathon', 'commit_history', 'grass'] },
  tdd: { name: '테스트 주도 개발', icon: '🧪', good: '10초 동안 안 맞을 때마다 피해 +10%, 최대 +40%', cost: '한 대 맞으면 처음부터', fits: ['two_factor', 'security_key', 'test_coverage'] },
  serverless: { name: '서버리스', icon: '☁️', good: '멈춰 있으면 쿨다운 -28%', cost: '걷는 동안에는 붙지 않아요', fits: ['firewall', 'do_not_disturb', 'hotfix', 'friday_deploy'] },
  crunch: { name: '크런치 모드', icon: '🥵', good: '체력이 절반 아래면 쿨다운 -28%', cost: '체력이 넉넉하면 붙지 않아요', fits: ['dark_mode', 'work_life'] },
  yolo: { name: 'YOLO 배포', icon: '🚨', good: '보스가 떨군 상자가 한 단계 좋아져요', cost: '보스의 체력 +60%', fits: [] },
};

/** 결정의 수치. 합친 시제품에서 잰 값이다 */
export const ADR_NUMBERS = {
  micro: { amount: 1, dmg: 0.85 },
  monorepo: { dmg: 1.35, slots: 3 },
  legacy: { dmg: 1.35 },
  /** 코드 리뷰의 오리는 스냅샷에서 3비트라 수를 늘리지 않는다 */
  pets: { dmg: 1.2, area: 1.2, amount: 1 },
  retry: { pierce: 2 },
  /** 확률, 폭발의 반경(px), 피해 = base + 레벨 × perLevel, 한 틱에 터지는 최대 수 (다음 틱에 터뜨린다: 폭발이 폭발을 부르지 않게) */
  event_queue: { chance: 0.1, r: 34, base: 12, perLevel: 1, max: 8 },
  gc: { gems: 60, r: 234, base: 20, perLevel: 1.5 },
  /** 걸은 1초마다, 최대 */
  agile: { perSecond: 0.04, max: 0.3 },
  tdd: { every: 10, step: 0.1, max: 0.4 },
  /** 이만큼(초) 넘게 멈춰 있으면 */
  serverless: { still: 0.4, cd: 0.72 },
  /** 체력이 이 비율 아래면 */
  crunch: { hp: 0.5, cd: 0.72 },
  yolo: { bossHp: 1.6, tier: 1 },
} as const;

/** 묻는 때 (게임 시간, 초). n 번째(1~4) 결정은 ADR_TIMES[n - 1] */
export const ADR_TIMES = [120, 300, 720, 1200] as const;
/** 한 번에 보여 주는 장수, 맞는 카드의 무게, 모노레포가 나올 수 있는 무기 수 */
export const ADR_CHOICES = 3;
export const ADR_FIT_WEIGHT = 3;
/** 결정 창의 열쇠: 새로고침이 다른 창(레벨업)에 쓰이지 않게 레벨과 겹치지 않는 수로 보낸다 (reroll 의 level 자리) */
export const ADR_KEY = 1000;

/** 결정이 보는 사람의 상태 (Player.adrState). 모두 이 파일이 센다 */
export interface AdrState {
  /** 멈춰 있은 시간, 안 맞은 시간(초) */
  still: number;
  noHit: number;
  /** 지난 물결 뒤로 주운 경험치의 수 (가비지 컬렉션) */
  gems: number;
}
export const newAdrState = (): AdrState => ({ still: 0, noHit: 0, gems: 0 });

export const hasAdr = (p: { adr?: readonly AdrId[] }, id: AdrId): boolean => p.adr !== undefined && p.adr.length > 0 && p.adr.includes(id);

/* ───────────── 창 ───────────── */

/** 결정 창을 연다 (n: 1~4). 부르기 전에 다른 창이 없는지(offers 가 null) 확인한다. 화면에는 room.ts 가 adr 메시지로 보낸다 */
export function openAdr(world: World, p: Player, n: number, choices: readonly AdrId[]): void {
  p.offers = [];
  p.offerKind = 'adr';
  p.adrOffers = [...choices];
  p.adrNo = n;
  p.offerTimer = 0;
  world.events.push({ type: 'offers', pid: p.id });
}

/** 떠 있는 결정 창에서 하나를 골랐다 (sim.ts 의 pickOffer 가 부른다: 창을 닫고 무적을 주는 것은 그쪽이 한다). 번호가 틀리면 false */
export function takeAdr(world: World, p: Player, choice: number): boolean {
  const id = p.adrOffers[choice];
  if (id === undefined) return false;
  p.adr.push(id);
  p.adrOffers = [];
  noteAdr(world, p, id);
  return true;
}

/** 새로고침 메시지가 어느 창을 두고 온 것인지 가리는 열쇠: 레벨업은 레벨, 결정은 ADR_KEY + n. 화면에 보낸 값과 같을 때만 받는다 (room.ts) */
export const offerKey = (p: Pick<Player, 'offerKind' | 'level' | 'adrNo'>): number => (p.offerKind === 'adr' ? ADR_KEY + p.adrNo : p.level);

/* ───────────── 2갈래가 채우는 곳 ───────────── */

/**
 * 2갈래: 때가 된 결정을 p.adrDue 에 쌓고(들어온 뒤의 것만: p.joined), 살아 있고 다른 창이 없으면 하나를 연다(openAdr).
 * 틱의 맨 끝(살리기 뒤)에 부른다: 막 일어난 사람도 그동안 지난 것을 차례로 받는다. 카드는 비밀 난수로 뽑는다
 */
export function askAdr(_world: World, _players: readonly Player[]): void {}

/** 2갈래: 지금 결정 창을 새로고침할 수 있는지 (남은 횟수는 레벨업과 같이 쓴다: p.rerolls). sim.ts 의 canReroll 이 부른다 */
export function canRerollAdr(_p: Player): boolean {
  return false;
}

/** 2갈래: 결정 창을 다시 뽑는다 (p.rerolls 를 하나 쓰고 openAdr 로 다시 연다). 바꿨으면 true. sim.ts 의 rerollOffers 가 부른다 */
export function rerollAdr(_world: World, _p: Player): boolean {
  return false;
}

/** 2갈래: 결정의 한 틱. 멈춘 시간·안 맞은 시간을 세고, 이벤트 큐의 폭발과 가비지 컬렉션의 물결을 낸다. 피해 적용 뒤, 무기 바로 앞에 부른다 */
export function tickAdr(_world: World, _grid: Grid, _active: readonly Player[], _dt: number): void {}

/** 2갈래: p 가 경험치 하나를 주웠다 (가비지 컬렉션) */
export function adrGem(_p: Player): void {}

/** 2갈래: p 가 맞아서 체력이 줄었다 (테스트 주도 개발) */
export function adrHurt(_p: Player): void {}

/** 2갈래: by 가 e 를 잡았다 (이벤트 큐: 다음 틱에 터질 자리를 적어 둔다). combat.ts 의 damage 가 부른다 */
export function adrKill(_world: World, _e: Enemy, _by: Player): void {}

/** 무기 하나의 능력치에 붙는 몫 */
export interface AdrMods {
  dmg: number;
  cd: number;
  area: number;
  amount: number;
  pierce: number;
}
const NO_MODS: AdrMods = { dmg: 1, cd: 1, area: 1, amount: 0, pierce: 0 };

/** 2갈래: 무기마다 붙는 것 (stats.ts 의 effectiveStats 가 부른다). 상태를 보는 카드는 HasUpgrades 에 그 칸이 없으면 0 으로 본다 */
export function adrMods(_p: HasUpgrades, _id: WeaponId): AdrMods {
  return NO_MODS;
}

/** 2갈래: 피해량에 더해지는 몫 (애자일, 테스트 주도 개발. stats.ts 의 mightOf 가 패시브와 같은 자리에서 더한다) */
export function adrMight(_p: HasUpgrades): number {
  return 0;
}

/** 2갈래: 가질 수 있는 무기 수 (모노레포는 3) */
export function weaponSlotsOf(_p: { adr?: readonly AdrId[] }): number {
  return WEAPON_SLOTS;
}

/** 2갈래: 보스가 나올 때의 체력 배율 (YOLO 배포. 그 보스가 따라 나온 사람의 결정을 본다). sim.ts 의 spawnEnemy 가 보스에만 부른다 */
export function adrBossHp(_anchor: Player, _type: EnemyId): number {
  return 1;
}

/** 2갈래: 보물상자의 단계(1~3) (YOLO 배포는 보스가 떨군 상자를 한 단계 위로. 티켓의 상자에는 붙지 않는다). sim.ts 의 openChest 가 부른다 */
export function adrChestTier(_p: Player, _fromTicket: boolean, tier: number): number {
  return tier;
}
