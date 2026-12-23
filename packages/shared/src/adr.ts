/**
 * 아키텍처 결정(ADR, 1.2.0): 2·5·12·20분에 세 장 중 하나를 골라 이번 판의 규칙을 바꾼다. 한 번 정하면 못 바꾸고, 같은 결정은 한 판에 한 번.
 *
 * 고르는 창은 레벨업과 같은 것을 쓴다: Player.offers 가 비어 있지 않으면(null 이 아니면) '고르는 중'이고, offerKind 가 무엇을 고르는지 말한다.
 * 결정을 고르는 동안 offers 는 빈 배열이고 카드는 adrOffers 에 있다 (강화 id 와 결정 id 가 한 배열에 섞이지 않게).
 *
 * 능력치를 바꾸는 카드는 stats.ts 의 effectiveStats·mightOf 가 adrMods·adrMight 로 곱하고 더한다: 메뉴의 수치도 같은 함수로 나온다.
 * 이동 속도를 바꾸는 카드는 넣지 않는다: 화면의 예측(client 의 predict.ts)이 속도를 강화 단계로만 구한다
 */
import { RUNNING, addZone, damage, flash, type Grid } from './combat';
import { DT } from './constants';
import { ENEMIES, UPGRADES, WEAPON_IDS, WEAPON_SLOTS, evolutionOf, type EnemyId, type UpgradeId, type WeaponDef, type WeaponId } from './content';
import { noteAdr } from './report';
import type { Enemy, Player, World } from './sim';
import { areaMultOf, lv, maxHpOf, type HasUpgrades } from './stats';

/** 순서가 곧 통신에서 쓰는 번호다 (4비트, 16장까지): 뒤에만 붙인다. UPGRADE_IDS 와 겹치는 이름을 쓰지 않는다 */
export const ADR_IDS = ['micro', 'monorepo', 'legacy', 'pets', 'retry', 'event_queue', 'gc', 'agile', 'tdd', 'serverless', 'crunch', 'yolo'] as const;
export type AdrId = (typeof ADR_IDS)[number];
export const isAdr = (v: unknown): v is AdrId => typeof v === 'string' && (ADR_IDS as readonly string[]).includes(v);

export interface AdrDef {
  name: string;
  icon: string;
  /** 카드의 두 줄: 좋은 점과 대가 (대가가 없으면 알아 둘 것) */
  good: string;
  cost: string;
  /** 둘째 줄이 진짜 대가인지: 고르면 잃는 것이 있다. 아니면 화면이 '대가'가 아니라 '참고'로 적는다 */
  downside: boolean;
  /** 이 가운데 하나라도 가지고 있으면 잘 맞는 카드다 (뽑힐 무게 ADR_FIT_WEIGHT 배). 비어 있으면 '아무 빌드나' 인 카드 */
  fits: readonly UpgradeId[];
}

/** 사내 동물 정책이 세게 하는 무기 (러버덕·카나리아·부엉이·고양이와 그 진화) */
export const ADR_PETS = ['rubber_duck', 'canary', 'night_owl', 'keyboard_cat', 'code_review', 'monitoring', 'wfh'] as const satisfies readonly WeaponId[];

/** 재시도 정책이 붙는 무기: 꿰뚫는 수가 정해져 있는 투사체. 나머지는 관통이 없거나(베기·불·폭탄) 이미 끝없이 꿰뚫는다 */
export const ADR_PIERCING = ['console_log', 'regex', 'ai_agent', 'brick_book', 'broadcast', 'multicast', 'logic_bomb', 'debugger', 'grep_r', 'agi', 'taocp', 'fork_bomb'] as const satisfies readonly WeaponId[];

/** 카드의 두 줄에 적힌 수는 아래 ADR_NUMBERS 와 같아야 한다 (adr.test.ts 가 견준다) */
export const ADRS: Record<AdrId, AdrDef> = {
  micro: { name: '마이크로서비스', icon: '🧩', good: '쏘고 던지고 부르는 것이 하나씩 더 나가요', cost: '잘게 쪼갠 만큼 모든 피해 -15%', downside: true, fits: [] },
  monorepo: { name: '모노레포', icon: '🗄️', good: '한곳에 모으니 모든 무기의 피해 +35%', cost: '무기는 3개까지만 가질 수 있어요', downside: true, fits: [] },
  legacy: { name: '레거시 존중', icon: '🏺', good: '돌아가면 안 건드려요. 진화하지 않은 무기의 피해 +35%', cost: '진화한 무기에는 붙지 않아요', downside: false, fits: [] },
  pets: { name: '사내 동물 정책', icon: '🐾', good: '오리·새·고양이 무기의 피해와 크기 +20%, 개수 +1', cost: '다른 무기와 코드 리뷰의 오리 수는 그대로예요', downside: false, fits: ADR_PETS },
  retry: { name: '재시도 정책', icon: '🔁', good: '날아가는 공격이 버그를 2마리 더 꿰뚫어요', cost: '베거나 태우는 무기는 그대로예요', downside: false, fits: ADR_PIERCING },
  event_queue: { name: '이벤트 큐', icon: '📨', good: '잡은 버그 10마리에 하나가 터져 옆의 버그도 다쳐요', cost: '어느 버그가 터질지는 아무도 몰라요', downside: false, fits: [] },
  gc: { name: '가비지 컬렉션', icon: '🗑️', good: '경험치를 60개 주울 때마다 둘레로 물결이 퍼져요', cost: '줍지 않으면 아무 일도 없어요', downside: false, fits: ['npm_install', 'side_project'] },
  agile: { name: '애자일', icon: '🚴', good: '쉬지 않고 걸으면 피해가 1초에 +4%, 최대 +30%', cost: '1초 넘게 멈추면 처음부터 다시', downside: true, fits: ['coffee', 'sprint', 'hackathon', 'commit_history', 'grass'] },
  tdd: { name: '테스트 주도 개발', icon: '🧪', good: '안 맞고 10초를 버틸 때마다 피해 +10%, 최대 +40%', cost: '한 대 맞으면 처음부터 다시', downside: true, fits: ['two_factor', 'security_key', 'test_coverage'] },
  serverless: { name: '서버리스', icon: '☁️', good: '가만히 서 있으면 더 자주 쏴요 (쿨다운 -28%)', cost: '걷는 동안에는 붙지 않아요', downside: true, fits: ['firewall', 'do_not_disturb', 'hotfix', 'friday_deploy'] },
  crunch: { name: '크런치 모드', icon: '🥵', good: '체력이 절반 아래면 더 자주 쏴요 (쿨다운 -28%)', cost: '체력을 채우면 원래대로 돌아가요', downside: false, fits: ['dark_mode', 'work_life'] },
  yolo: { name: 'YOLO 배포', icon: '🚨', good: '내 곁에 나오는 보스의 상자가 한 단계 좋아요 (1개 → 3개 → 5개)', cost: '그 보스는 체력 +60%', downside: true, fits: [] },
};

/** 결정의 수치. 합친 시제품에서 잰 값이다 */
export const ADR_NUMBERS = {
  micro: { amount: 1, dmg: 0.85 },
  monorepo: { dmg: 1.35, slots: 3 },
  legacy: { dmg: 1.35 },
  /** 코드 리뷰의 오리는 스냅샷에서 3비트라 수를 늘리지 않는다 */
  pets: { dmg: 1.2, area: 1.2, amount: 1 },
  retry: { pierce: 2 },
  /** 확률, 폭발의 반경(px), 피해 = base + 레벨 × perLevel, 한 틱에 터지는 최대 수 (다음 틱에 터뜨린다: 한 틱 안에서 폭발이 폭발을 끝없이 부르지 않게) */
  event_queue: { chance: 0.1, r: 34, base: 12, perLevel: 1, max: 8 },
  /** 주운 경험치의 수, 물결의 반경(px)과 퍼지는 시간(초), 피해, 물결 사이의 간격(초: 자석으로 한꺼번에 주워도 물결이 겹치지 않고 차례로 나간다) */
  gc: { gems: 60, r: 234, dur: 0.9, base: 20, perLevel: 1.5, gap: 0.5 },
  /** 걸은 1초마다, 최대, 이만큼(초)까지 멈추는 것은 봐준다 (레벨업 카드를 누른 손가락이 돌아올 틈: 화면의 RESUME_GRACE_MS 보다 조금 길다) */
  agile: { perSecond: 0.04, max: 0.3, rest: 1 },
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

/**
 * 결정이 보는 사람의 상태 (Player.adrState). 모두 이 파일이 센다. 결정이 하나라도 있는 동안, 살아 있고 고르는 중이 아닌 틱에만 흐른다:
 * 선택창·상자 창·일시정지로 시간을 벌 수 없다 (월드가 멈췄거나, 함께 하기에서는 고르는 사람을 건너뛴다)
 */
export interface AdrState {
  /** 멈춰 있은 시간, 쉬지 않고 걸은 시간(잠깐 멈춘 것은 봐준다: agile.rest), 안 맞은 시간(초) */
  still: number;
  walk: number;
  noHit: number;
  /** 지난 물결 뒤로 주운 경험치의 수와, 다음 물결까지 기다리는 시간(초) (가비지 컬렉션) */
  gems: number;
  gap: number;
  /** 다음 틱에 터질 자리 (이벤트 큐) */
  booms: [number, number][];
  /** 돌고 있는 쿨다운에 이미 곱해 둔 배율 (서버리스, 크런치 모드. paceCooldowns) */
  cd: number;
}
export const newAdrState = (): AdrState => ({ still: 0, walk: 0, noHit: 0, gems: 0, gap: 0, booms: [], cd: 1 });

/** 시간 비교의 오차 (소수 덧셈으로 쌓이는 아주 작은 값) */
const EPS = 1e-9;

/**
 * 저장된 값이나 넘겨받은 값에서 한 사람이 고른 결정만 걸러 낸다 (순위표 기록: 서버의 leaderboard.ts, store-postgres.ts). 배열이 아니면 null.
 * 모르는 이름과 겹치는 것은 버리고, 한 판에 고를 수 있는 수까지만
 */
export const pickedAdrs = (raw: unknown): AdrId[] | null => (Array.isArray(raw) ? [...new Set(raw.filter(isAdr))].slice(0, ADR_TIMES.length) : null);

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
  // 세는 것은 고른 때부터다: 이미 안 맞고 버틴 시간이 고르자마자 피해가 되지 않게
  if (id === 'tdd') p.adrState.noHit = 0;
  else if (id === 'agile') p.adrState.walk = 0;
  noteAdr(world, p, id);
  return true;
}

/** 새로고침 메시지가 어느 창을 두고 온 것인지 가리는 열쇠: 레벨업은 레벨, 결정은 ADR_KEY + n. 화면에 보낸 값과 같을 때만 받는다 (room.ts) */
export const offerKey = (p: Pick<Player, 'offerKind' | 'level' | 'adrNo'>): number => (p.offerKind === 'adr' ? ADR_KEY + p.adrNo : p.level);

/** p 에게 나올 수 있는 결정: 아직 고르지 않은 것. 모노레포는 무기가 정해진 칸(3) 안일 때만 (가진 무기를 빼앗지 않는다) */
function adrPool(p: Player): AdrId[] {
  const weapons = WEAPON_IDS.filter((w) => lv(p, w) > 0).length;
  return ADR_IDS.filter((id) => !p.adr.includes(id) && (id !== 'monorepo' || weapons <= ADR_NUMBERS.monorepo.slots));
}

/**
 * 카드를 뽑는다. 세 장 중 하나는 꼭 '아무 빌드나'인 카드(fits 가 빈 것)이고, 나머지는 맞는 것을 가진 카드의 무게가 ADR_FIT_WEIGHT 배다.
 * 보여 주는 순서는 섞는다: 시간이 다 되면 첫 장이 골라지므로 늘 같은 종류가 앞에 오지 않게. shown 은 새로고침할 때 지금 보이는 카드(뺀다)
 */
function drawAdrs(world: World, p: Player, shown: readonly AdrId[]): AdrId[] {
  const out: AdrId[] = [];
  const weight = (id: AdrId): number => (ADRS[id].fits.some((u) => lv(p, u) > 0) ? ADR_FIT_WEIGHT : 1);
  const take = (from: readonly AdrId[]): void => {
    if (from.length === 0) return;
    let roll = world.secret() * from.reduce((sum, id) => sum + weight(id), 0);
    out.push(from.find((id) => (roll -= weight(id)) < 0) ?? from[from.length - 1]!);
  };
  const pool = adrPool(p).filter((id) => !shown.includes(id));
  take(pool.filter((id) => ADRS[id].fits.length === 0));
  while (out.length < Math.min(ADR_CHOICES, pool.length)) take(pool.filter((id) => !out.includes(id)));
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(world.secret() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * 때가 된 결정을 p.adrDue 에 쌓고(들어온 뒤의 것만: p.joined), 살아 있고 다른 창이 없으면 하나를 연다(openAdr).
 * 틱의 맨 끝(살리기 뒤)에 부른다: 일어난 사람도 그동안 지난 것을 차례로 받는다. 카드는 비밀 난수로 뽑는다.
 * 막 일어난 사람의 무적(shield 2초)이 도는 동안에는 묻지 않는다: 함께 하기에서는 고르는 동안에도 월드가 돌아,
 * 창을 읽다 보면 떼에서 빠져나올 시간이 다 닳는다
 */
export function askAdr(world: World, players: readonly Player[]): void {
  if (world.time < ADR_TIMES[0]) return;
  for (const p of players) {
    if (!p.body) continue;
    for (let n = 1; n <= ADR_TIMES.length; n++) {
      const at = ADR_TIMES[n - 1]!;
      if (world.time >= at && p.joined < at && n > p.adrNo && !p.adrDue.includes(n)) p.adrDue.push(n);
    }
    if (p.adrDue.length === 0 || !p.alive || p.shield > 0 || p.offers !== null || p.opening > 0) continue;
    const n = p.adrDue.shift()!;
    openAdr(world, p, n, drawAdrs(world, p, []));
  }
}

/** 지금 결정 창을 새로고침할 수 있는지: 지금 카드 말고 세 장을 다시 채울 수 있다 (남은 횟수는 레벨업과 같이 쓴다: p.rerolls. sim.ts 의 canReroll 이 먼저 본다) */
export function canRerollAdr(p: Player): boolean {
  return p.rerolls > 0 && adrPool(p).filter((id) => !p.adrOffers.includes(id)).length >= p.adrOffers.length;
}

/** 결정 창을 다시 뽑는다: 지금 카드는 빼고, 같은 규칙으로, 제한 시간도 처음부터. 바꿨으면 true. sim.ts 의 rerollOffers 가 부른다 */
export function rerollAdr(world: World, p: Player): boolean {
  if (!canRerollAdr(p)) return false;
  p.rerolls--;
  openAdr(world, p, p.adrNo, drawAdrs(world, p, p.adrOffers));
  return true;
}

/* ───────────── 판에서 하는 일 ───────────── */

/** 결정의 한 틱. 멈춘 시간·걸은 시간·안 맞은 시간을 세고, 이벤트 큐의 폭발과 가비지 컬렉션의 물결을 낸다. 피해 적용 뒤, 무기 바로 앞에 부른다 */
export function tickAdr(world: World, grid: Grid, active: readonly Player[], dt: number): void {
  // 고르는 중인 사람의 것도 터뜨린다 (고르기 전에 쏜 것이 잡았다): 미루면 창을 닫을 때 버그가 떠난 자리에서 터진다
  for (const p of world.players.values()) {
    if (p.adrState.booms.length === 0) continue;
    // 이번 틱의 목록을 먼저 떼어 둔다: 폭발로 쓰러진 버그는 다음 틱에 터진다
    const due = p.adrState.booms;
    p.adrState.booms = [];
    if (!p.alive) continue;
    const { r, base, perLevel } = ADR_NUMBERS.event_queue;
    const reach = r * areaMultOf(p);
    for (const [x, y] of due) {
      grid.near(x, y, reach, (e) => damage(world, e, base + p.level * perLevel, p, false, 'event_queue'));
      flash(world, p, 'hot_reload', 'blast', x, y, reach, 0, 0.2);
    }
  }
  for (const p of active) {
    if (p.adr.length === 0 || !p.alive) continue;
    const s = p.adrState;
    // 멈춰 있는지는 지금의 입력과 이번 틱에 실제로 간 거리를 함께 본다: 틱이 끝나기 직전에만 손을 떼어 걸으면서 멈춘 척할 수 없게
    const went = Math.hypot(p.preX + p.dx * (1 - p.part), p.preY + p.dy * (1 - p.part));
    if (Math.max(went, Math.hypot(p.dx, p.dy)) >= RUNNING) {
      s.still = 0;
      s.walk += dt;
    } else {
      s.still += dt;
      if (s.still > ADR_NUMBERS.agile.rest + EPS) s.walk = 0;
    }
    s.noHit += dt;
    if (s.gap > 0) s.gap -= dt;
    const gc = ADR_NUMBERS.gc;
    if (s.gems < gc.gems || s.gap > EPS) continue;
    // 패킷 플러딩의 물결과 같은 판정과 그림이다 (combat.ts 의 sweepWave). 자리가 없으면 다음 틱에 다시 낸다
    const wave = { kind: 'wave', w: 'flooding', src: 'gc', owner: p.id, x: p.x, y: p.y, r: gc.r, aux: 2, ttl: gc.dur + DT, dmg: gc.base + p.level * gc.perLevel, every: 0, band: 6 } as const;
    if (!addZone(world, wave)) continue;
    s.gems -= gc.gems;
    s.gap = gc.gap;
  }
}

/** p 가 경험치 하나를 주웠다 (가비지 컬렉션) */
export function adrGem(p: Player): void {
  if (hasAdr(p, 'gc')) p.adrState.gems++;
}

/** p 가 맞아서 체력이 줄었다 (테스트 주도 개발) */
export function adrHurt(p: Player): void {
  p.adrState.noHit = 0;
}

/** by 가 e 를 잡았다 (이벤트 큐: 다음 틱에 터질 자리를 적어 둔다. 화면에 보이는 일이라 보이는 난수를 쓴다). combat.ts 의 damage 가 부른다 */
export function adrKill(world: World, e: Enemy, by: Player): void {
  if (!hasAdr(by, 'event_queue') || world.rng() >= ADR_NUMBERS.event_queue.chance) return;
  if (by.adrState.booms.length < ADR_NUMBERS.event_queue.max) by.adrState.booms.push([e.x, e.y]);
}

/** 무기 하나의 능력치에 붙는 몫 */
export interface AdrMods {
  dmg: number;
  cd: number;
  area: number;
  amount: number;
  pierce: number;
}
const NO_MODS: Readonly<AdrMods> = { dmg: 1, cd: 1, area: 1, amount: 0, pierce: 0 };

/** 모든 무기의 쿨다운에 곱하는 몫: 서버리스(서 있는 동안)와 크런치 모드(체력이 절반 아래인 동안) */
function adrCd(p: HasUpgrades): number {
  const { serverless, crunch } = ADR_NUMBERS;
  let cd = 1;
  if (hasAdr(p, 'serverless') && (p.adrState?.still ?? 0) > serverless.still + EPS) cd *= serverless.cd;
  if (hasAdr(p, 'crunch') && p.hp !== undefined && p.hp < maxHpOf(p) * crunch.hp) cd *= crunch.cd;
  return cd;
}

/**
 * 서버리스·크런치의 상태가 바뀌었으면 돌고 있는 쿨다운의 남은 시간을 그만큼 줄이거나 늘린다. combat.ts 의 runWeapons 가 맨 앞에서 부른다.
 * 무기는 쏠 때의 배율로 다음 쿨다운을 정한다: 이것이 없으면 쏘기 직전에만 잠깐 서도 온전히 빨라지고, 쏜 뒤에 내내 서 있어도 하나도 빨라지지 않는다.
 * 커밋 히스토리와 잔디 심기는 발자국의 간격을 on 에 센다 (다른 무기의 on 은 켜져 있는 시간이라 그대로 둔다).
 * 방화벽·방해 금지 모드·코드 리뷰는 고치지 않는다: 이 셋의 쿨다운은 cd 가 아니라 적마다 다음에 맞을 때(combat.ts 의 lock)라,
 * 그 적을 때리는 순간의 상태로 다음 간격(0.5~1.3초)이 정해진다. 간격이 짧아 보통으로 움직이면 평균은 상태에 있은 시간에 비례하고,
 * 고치려면 바뀔 때마다 적 수백 마리의 잠금을 훑어야 한다
 */
export function paceCooldowns(p: Player): void {
  if (p.adr.length === 0) return;
  const now = adrCd(p);
  const k = now / p.adrState.cd;
  if (k === 1) return;
  p.adrState.cd = now;
  for (const w of WEAPON_IDS) if (p.cd[w]) p.cd[w] *= k;
  for (const w of ['commit_history', 'grass'] as const) if (p.on[w]) p.on[w] *= k;
}

/**
 * 무기마다 붙는 것 (stats.ts 의 effectiveStats 가 부른다). 상태를 보는 카드는 HasUpgrades 에 그 칸이 없으면 붙지 않는다.
 * 무기가 받지 않는 능력치(ignores)는 패시브처럼 건너뛴다: 방화벽·코드 리뷰처럼 개수가 정해진 무기는 늘지 않는다
 */
export function adrMods(p: HasUpgrades, id: WeaponId): Readonly<AdrMods> {
  if (!p.adr || p.adr.length === 0) return NO_MODS;
  const N = ADR_NUMBERS;
  const counted = !(UPGRADES[id] as WeaponDef).ignores?.includes('amount');
  const m: AdrMods = { ...NO_MODS };
  m.cd = adrCd(p);
  for (const adr of p.adr) {
    if (adr === 'micro') {
      m.dmg *= N.micro.dmg;
      if (counted) m.amount += N.micro.amount;
    } else if (adr === 'monorepo') m.dmg *= N.monorepo.dmg;
    else if (adr === 'legacy') {
      if (!evolutionOf(id)) m.dmg *= N.legacy.dmg;
    } else if (adr === 'pets') {
      if (!(ADR_PETS as readonly WeaponId[]).includes(id)) continue;
      m.dmg *= N.pets.dmg;
      m.area *= N.pets.area;
      if (counted) m.amount += N.pets.amount;
    } else if (adr === 'retry') {
      if ((ADR_PIERCING as readonly WeaponId[]).includes(id)) m.pierce += N.retry.pierce;
    }
  }
  return m;
}

/** 피해량에 더해지는 몫 (애자일, 테스트 주도 개발. stats.ts 의 mightOf 가 패시브와 같은 자리에서 더한다) */
export function adrMight(p: HasUpgrades): number {
  if (!p.adr || p.adr.length === 0 || !p.adrState) return 0;
  const { agile, tdd } = ADR_NUMBERS;
  let might = 0;
  if (hasAdr(p, 'agile')) might += Math.min(agile.max, p.adrState.walk * agile.perSecond);
  if (hasAdr(p, 'tdd')) might += Math.min(tdd.max, Math.floor((p.adrState.noHit + EPS) / tdd.every) * tdd.step);
  return might;
}

/** 가질 수 있는 무기 수 (모노레포는 3) */
export const weaponSlotsOf = (p: { adr?: readonly AdrId[] }): number => (hasAdr(p, 'monorepo') ? ADR_NUMBERS.monorepo.slots : WEAPON_SLOTS);

/**
 * YOLO 배포로 세진 보스인지: 그 보스가 따라 나온 사람의 결정을 본다 (sim.ts 의 spawnEnemy 가 나올 때 한 번 정해 적에 적어 둔다: Enemy.yolo).
 * 체력이 늘어난 바로 그 보스의 상자가 한 단계 좋다. 누가 잡고 누가 열어도 같아서, 함께 하기에서 대가 없이 상자만 좋아지지 않는다.
 * 상자를 떨구지 않는 월요일 아침과, 이미 가장 좋은 상자를 가진 전면 장애(체력을 finale.ts 가 따로 정한다)에는 붙지 않는다
 */
export const isYoloBoss = (anchor: Player, type: EnemyId): boolean => ENEMIES[type].boss === true && type !== 'monday' && type !== 'outage' && hasAdr(anchor, 'yolo');
