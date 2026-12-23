import {
  ADR_IDS,
  CHARACTERS,
  CHARACTER_IDS,
  EVOLUTIONS,
  STAGES,
  WEAPON_IDS,
  WEAPON_SLOTS,
  isCharacter,
  type AdrId,
  type CharacterId,
  type EnemyId,
  type StageId,
  type UpgradeId,
} from '@friday-deploy/shared';
import { keep } from './chest';
import { codexProgress, type Codex } from './codex';

/**
 * 업적과 해금 (0.9.0). 도감처럼 이 브라우저(localStorage)에만 남는다. 서버로 보내지 않는다.
 * 업적을 이루면 캐릭터나 스테이지가 열린다. 서버는 잠겼는지 모르고 목록의 번호면 받는다:
 * 그래서 조작으로 잠긴 것을 고를 수 있어도 판과 순위표가 흔들리지 않게, 캐릭터는 장단점을 맞추고
 * 잠긴 스테이지는 더 어려운 스테이지다 (docs/SECURITY.md).
 *
 * 무엇을 이뤘는지는 서버가 보낸 내 스냅샷(시간, 처치 수, 레벨, 가진 것)과 판 끝(over)에서 읽는다.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다). 화면에 넣는 것은 main.ts 가 textContent 로 한다.
 */

/** localStorage 의 열쇠. 값은 {"v":1,"a":[업적 id...],"c":[한 판을 끝낸 캐릭터 id...],"b":1(지하실을 이미 해 봤다)} */
export const ACHIEVEMENTS_KEY = 'achievements';
const FORMAT = 1;

/** 지금 판에 대해 아는 것 (스냅샷과 판 끝에서 모은다) */
export interface RunFacts {
  stage: StageId;
  coop: boolean;
  char: CharacterId;
  /** 판의 시간(초) */
  time: number;
  /** 내가 잡은 버그 수 */
  kills: number;
  level: number;
  up: Partial<Record<UpgradeId, number>>;
  overtimePay: number;
  /** 판이 끝났다 (over 를 받았다) */
  ended: boolean;
  /** 관전만 했다 (캐릭터가 없었다) */
  watched: boolean;
  /**
   * 1.2.0 (main.ts 가 채워 넘긴다). 이번 판에 고른 결정, 전면 장애를 이기고 끝났는지(판 끝에만),
   * 이번 판에 닫은 티켓 수, 이번 판에 내가 살린 동료의 수
   */
  adr?: readonly AdrId[];
  won?: boolean;
  tickets?: number;
  raises?: number;
}

export interface Progress {
  /** 이룬 업적 */
  a: Set<AchievementId>;
  /** 한 판을 끝까지 해 본 캐릭터 */
  c: Set<CharacterId>;
  /** 0.9.0 전에 이미 레거시 지하실을 해 봤다 (그대로 열어 둔다) */
  b: boolean;
}

interface AchievementDef {
  icon: string;
  name: string;
  /** 무엇을 하면 되는지 (쉬운 말로) */
  desc: string;
  /** 이 업적으로 열리는 것 */
  unlocks?: { char?: CharacterId; stage?: StageId };
  check: (f: RunFacts, ctx: { codex: Codex; progress: Progress }) => boolean;
  /**
   * 이번 판에서 얼마나 왔는지 [지금, 목표] (1.2.0). 결과 화면의 '다음 목표'(nextGoal)가 쓴다. 한 판으로 재는 것만 있고,
   * 이 판으로는 이룰 수 없는 것(다른 스테이지, 혼자 한 판)은 지금을 0 으로 준다. unit: 남은 수를 적는 말
   */
  progress?: (f: RunFacts) => [number, number];
  unit?: (left: number) => string;
}

const MIN = 60;
/** 2분 24초 / 40초 / 3분 */
const minutes = (sec: number): string => {
  const s = Math.ceil(sec);
  return [s >= MIN ? `${Math.floor(s / MIN)}분` : '', s % MIN > 0 ? `${s % MIN}초` : ''].filter(Boolean).join(' ');
};
const bugs = (n: number): string => `버그 ${n.toLocaleString('ko-KR')}마리`;
const lasted = (f: RunFacts, stage: StageId, goal: number): [number, number] => [f.stage === stage ? f.time : 0, goal];
const evolvedCount = (up: Partial<Record<UpgradeId, number>>): number => EVOLUTIONS.filter((e) => (up[e.id] ?? 0) > 0).length;
const weaponCount = (up: Partial<Record<UpgradeId, number>>): number => WEAPON_IDS.filter((id) => (up[id] ?? 0) > 0).length;
const codexEvolved = (codex: Codex): number => EVOLUTIONS.filter((e) => codex.u.has(e.id)).length;

/** 업적. 순서가 곧 화면의 순서다. id 는 브라우저에 저장되니 바꾸지 말 것 (지우면 그 업적은 사라진 것으로 본다) */
export const ACHIEVEMENTS = {
  first_run: { icon: '🏁', name: '첫 출근', desc: '한 판을 끝까지 해 보기', check: (f) => f.ended && !f.watched },
  office_15: {
    icon: '🕒',
    name: '반차 생존',
    desc: '금요일 사무실에서 15분 버티기',
    unlocks: { stage: 'basement' },
    check: (f) => f.stage === 'office' && f.time >= 15 * MIN,
    progress: (f) => lasted(f, 'office', 15 * MIN),
    unit: minutes,
  },
  office_30: {
    icon: '🌙',
    name: '첫 퇴근',
    desc: '금요일 사무실에서 30분 버티기',
    unlocks: { char: 'senior' },
    check: (f) => f.stage === 'office' && f.time >= 30 * MIN,
    progress: (f) => lasted(f, 'office', 30 * MIN),
    unit: minutes,
  },
  basement_10: {
    icon: '🕯️',
    name: '지하실 적응',
    desc: '레거시 지하실에서 10분 버티기',
    check: (f) => f.stage === 'basement' && f.time >= 10 * MIN,
    progress: (f) => lasted(f, 'basement', 10 * MIN),
    unit: minutes,
  },
  basement_30: {
    icon: '🏚️',
    name: '레거시 정복',
    desc: '레거시 지하실에서 30분 버티기',
    check: (f) => f.stage === 'basement' && f.time >= 30 * MIN,
    progress: (f) => lasted(f, 'basement', 30 * MIN),
    unit: minutes,
  },
  kills_500: {
    icon: '🐛',
    name: '버그 사냥꾼',
    desc: '한 판에 버그 500마리 잡기',
    check: (f) => f.kills >= 500,
    progress: (f) => [f.kills, 500],
    unit: bugs,
  },
  kills_2000: {
    icon: '🔥',
    name: '야근 전사',
    desc: '한 판에 버그 2,000마리 잡기',
    unlocks: { char: 'startup' },
    check: (f) => f.kills >= 2000,
    progress: (f) => [f.kills, 2000],
    unit: bugs,
  },
  kills_5000: {
    icon: '💥',
    name: '버그 박멸',
    desc: '한 판에 버그 5,000마리 잡기',
    check: (f) => f.kills >= 5000,
    progress: (f) => [f.kills, 5000],
    unit: bugs,
  },
  first_evo: {
    icon: '✨',
    name: '첫 진화',
    desc: '무기를 한 번 진화시키기',
    unlocks: { char: 'devops' },
    check: (f) => evolvedCount(f.up) > 0,
  },
  evo_5: { icon: '🧬', name: '진화 수집가', desc: '진화 무기 다섯 가지 만들어 보기', check: (_f, { codex }) => codexEvolved(codex) >= 5 },
  full_slots: {
    icon: '🧰',
    name: '풀스택',
    desc: `한 판에 무기 ${WEAPON_SLOTS}개 모두 채우기`,
    check: (f) => weaponCount(f.up) >= WEAPON_SLOTS,
    progress: (f) => [weaponCount(f.up), WEAPON_SLOTS],
    unit: (n) => `무기 ${n}개`,
  },
  level_30: {
    icon: '📈',
    name: '승진 대상자',
    desc: '한 판에 30레벨 되기',
    check: (f) => f.level >= 30,
    progress: (f) => [f.level, 30],
    unit: (n) => `${n}레벨`,
  },
  overtime: { icon: '💼', name: '야근 수당', desc: '강화를 모두 마치고 야근 수당 받기', check: (f) => f.overtimePay > 0 },
  pair_10: {
    icon: '🤝',
    name: '페어 프로그래밍',
    desc: '함께 하기에서 10분 버티기',
    check: (f) => f.coop && f.time >= 10 * MIN,
    progress: (f) => [f.coop ? f.time : 0, 10 * MIN],
    unit: minutes,
  },
  codex_half: {
    icon: '📖',
    name: '문서화 장인',
    desc: '도감 절반 채우기',
    check: (_f, { codex }) => {
      const p = codexProgress(codex);
      return p.found * 2 >= p.total;
    },
  },
  all_chars: {
    icon: '👥',
    name: '올스타 팀',
    desc: `캐릭터 ${CHARACTER_IDS.length}명으로 모두 한 판씩 끝내기`,
    check: (_f, { progress }) => CHARACTER_IDS.every((c) => progress.c.has(c)),
  },
  // 1.2.0
  outage_down: { icon: '🚨', name: '무중단 배포', desc: '마지막 보스 전면 장애를 쓰러뜨리고 30분을 채워 퇴근하기', check: (f) => f.won === true },
  adr_all: {
    icon: '📜',
    name: '의사 결정자',
    desc: `서로 다른 결정 ${ADR_IDS.length}가지 해 보기`,
    check: (_f, { codex }) => ADR_IDS.every((id) => codex.a.has(id)),
  },
  ticket_5: {
    icon: '🎫',
    name: '온콜 담당',
    desc: '한 판에 티켓 5번 닫기',
    check: (f) => (f.tickets ?? 0) >= 5,
    progress: (f) => [f.tickets ?? 0, 5],
    unit: (n) => `티켓 ${n}번`,
  },
  raise_1: { icon: '🤲', name: '코드 리뷰어의 손길', desc: '함께 하기에서 쓰러진 동료 살리기', check: (f) => (f.raises ?? 0) >= 1 },
} as const satisfies Record<string, AchievementDef>;

export type AchievementId = keyof typeof ACHIEVEMENTS;
export const ACHIEVEMENT_IDS = Object.keys(ACHIEVEMENTS) as AchievementId[];
const isAchievement = (v: unknown): v is AchievementId => typeof v === 'string' && Object.hasOwn(ACHIEVEMENTS, v);

export const emptyProgress = (): Progress => ({ a: new Set(), c: new Set(), b: false });

/** 저장된 문자열 → 진행. 망가졌거나 모르는 형식이면 빈 진행. 모르는 id 는 버린다 (다른 탭이나 손으로 고친 값도 들어올 수 있다) */
export function parseProgress(raw: string | null): Progress {
  const p = emptyProgress();
  if (!raw) return p;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return p;
  }
  if (typeof data !== 'object' || data === null) return p;
  const { v, a, c, b } = data as { v?: unknown; a?: unknown; c?: unknown; b?: unknown };
  if (v !== FORMAT) return p;
  if (Array.isArray(a)) for (const id of a.slice(0, ACHIEVEMENT_IDS.length * 2)) if (isAchievement(id)) p.a.add(id);
  if (Array.isArray(c)) for (const id of c.slice(0, CHARACTER_IDS.length * 2)) if (isCharacter(id)) p.c.add(id);
  p.b = b === 1;
  return p;
}

/** 진행 → 저장할 문자열 (정의 순서로) */
export function serializeProgress(p: Progress): string {
  return JSON.stringify({
    v: FORMAT,
    a: ACHIEVEMENT_IDS.filter((id) => p.a.has(id)),
    c: CHARACTER_IDS.filter((id) => p.c.has(id)),
    ...(p.b ? { b: 1 } : {}),
  });
}

/**
 * from 에 있는 것을 into 에 더한다. 새로 더한 것이 있으면 true.
 * 진행은 늘기만 하므로 합치면 어느 쪽도 잃지 않는다: 탭을 여러 개 열어 두었을 때, 먼저 연 탭이 저장하면서
 * 다른 탭이 그사이 적은 것을 지우지 않게 저장하기 직전에 저장된 값을 다시 읽어 합친다 (main.ts)
 */
export function mergeProgress(into: Progress, from: Progress): boolean {
  const before = into.a.size + into.c.size + Number(into.b);
  for (const id of from.a) into.a.add(id);
  for (const id of from.c) into.c.add(id);
  into.b ||= from.b;
  return into.a.size + into.c.size + Number(into.b) !== before;
}

/** 레거시 지하실에만 나오는 버그 (첫 스테이지에는 없는 것). 웨이브 표와 따로 오는 보스(extraBosses)도 센다: 빼면 사무실에서 만난 보스로 지하실이 열린다 */
export const BASEMENT_ONLY: ReadonlySet<EnemyId> = (() => {
  const of = (stage: StageId): Set<EnemyId> => {
    const set = new Set<EnemyId>([STAGES[stage].swarm]);
    for (const w of STAGES[stage].waves) {
      for (const t of w.types) set.add(t);
      if (w.boss) set.add(w.boss.type);
    }
    for (const b of STAGES[stage].extraBosses) set.add(b.type);
    return set;
  };
  const office = of('office');
  return new Set([...of('basement')].filter((id) => !office.has(id)));
})();

/**
 * 0.9.0 전에 이미 지하실을 해 본 브라우저는 지하실을 그대로 열어 둔다:
 * 도감에 지하실에만 나오는 버그가 있거나, 지하실을 골라 둔 채였으면. 새로 열렸으면 true
 */
export function grandfather(p: Progress, codex: Codex, storedStage: string | null): boolean {
  if (p.b) return false;
  const seen = storedStage === 'basement' || [...codex.e].some((id) => BASEMENT_ONLY.has(id));
  if (seen) p.b = true;
  return seen;
}

/** 지금 판에서 새로 이룬 업적을 적고 돌려준다 (없으면 빈 배열). 판이 끝났으면 캐릭터도 적는다 */
export function recordRun(p: Progress, f: RunFacts, codex: Codex): AchievementId[] {
  if (f.ended && !f.watched) p.c.add(f.char);
  if (f.watched) return [];
  const fresh: AchievementId[] = [];
  for (const id of ACHIEVEMENT_IDS) {
    if (p.a.has(id)) continue;
    const def: AchievementDef = ACHIEVEMENTS[id];
    if (!def.check(f, { codex, progress: p })) continue;
    p.a.add(id);
    fresh.push(id);
  }
  return fresh;
}

/** 남은 것이 목표의 이만큼 안일 때만 다음 목표로 보여 준다: 멀리 남은 것을 적으면 '거의 다 왔다'가 아니다 */
const NEAR_GOAL = 0.3;

/** 결과 화면의 다음 목표 후보. far: 남은 것이 목표에서 차지하는 몫 (0~1). 작을수록 가깝다 */
export interface NextGoal {
  id: AchievementId;
  text: string;
  far: number;
}

/**
 * 아직 이루지 못한 업적 가운데 이번 판이 가장 가까이 간 것 (progress 가 있고, 남은 것이 30% 안일 때만). 없으면 null.
 * text: 결과 화면에 그대로 적을 한 줄. 무엇이 열리는 업적이면 열리는 것의 이름으로 적는다 ('레거시 지하실까지 2분 24초!').
 * main.ts 의 showResult 가 부른다 (이번 판의 업적을 모두 적은 뒤)
 */
export function nextGoal(p: Progress, f: RunFacts): NextGoal | null {
  if (f.watched) return null;
  let best: NextGoal | null = null;
  let nearest = NEAR_GOAL;
  for (const id of ACHIEVEMENT_IDS) {
    const def: AchievementDef = ACHIEVEMENTS[id];
    if (p.a.has(id) || !def.progress || !def.unit) continue;
    const [now, goal] = def.progress(f);
    const left = goal - now;
    // 소수 오차로 70% 가 조금 모자라게 셈해지는 것은 봐준다. 똑같이 가까우면 앞의 것
    if (!(left > 0) || left / goal > nearest + (best ? -1e-9 : 1e-9)) continue;
    nearest = left / goal;
    const name = def.unlocks?.stage ? STAGES[def.unlocks.stage].name : def.unlocks?.char ? CHARACTERS[def.unlocks.char].name : def.name;
    best = { id, text: `${name}까지 ${def.unit(left)}!`, far: nearest };
  }
  return best;
}

/** 이 캐릭터를 여는 업적 (처음부터 열린 캐릭터면 undefined) */
export function charUnlockedBy(char: CharacterId): AchievementId | undefined {
  return ACHIEVEMENT_IDS.find((id) => (ACHIEVEMENTS[id] as AchievementDef).unlocks?.char === char);
}

/** 이 스테이지를 여는 업적 (처음부터 열린 스테이지면 undefined) */
export function stageUnlockedBy(stage: StageId): AchievementId | undefined {
  return ACHIEVEMENT_IDS.find((id) => (ACHIEVEMENTS[id] as AchievementDef).unlocks?.stage === stage);
}

export function charLocked(p: Progress, char: CharacterId): boolean {
  const by = charUnlockedBy(char);
  return by !== undefined && !p.a.has(by);
}

export function stageLockedBy(p: Progress, stage: StageId): boolean {
  const by = stageUnlockedBy(stage);
  if (by === undefined || p.a.has(by)) return false;
  return !(stage === 'basement' && p.b);
}

/** 업적을 이뤘을 때의 알림. 예: "🎖️ 업적: 🌙 첫 퇴근 · 🧓 시니어 개발자가 열렸어요" */
export function achievementText(id: AchievementId, unlockName?: string): string {
  return `🎖️ 업적: ${titleOf(id)}${unlockName ? ` · ${openedText(unlockName)}` : ''}`;
}
const titleOf = (id: AchievementId): string => `${ACHIEVEMENTS[id].icon} ${ACHIEVEMENTS[id].name}`;
const openedText = (unlockName: string): string => `${unlockName}${josa(unlockName)} 열렸어요`;

/** 열린 것이 없는 새 업적을 이름으로 적는 수. 이보다 많으면 몇 개인지만 (모두는 업적 창에 있다) */
const NAMED_OTHERS = 2;
/** 무엇이 열린 업적이 하나도 없는 판에서는 이만큼까지: 접으면 '새 업적 3개' 아래에 '업적 3개' 만 남는다 (첫 판이 대개 그렇다) */
const NAMED_ALONE = 4;

/**
 * 결과 화면에 적을 새 업적. unlocks: 무엇이 열린 업적은 하나에 한 줄씩 (열린 것부터), others: 나머지는 한 줄에 모아서 (없으면 빈 문자열).
 * 예: "🧓 시니어 개발자가 열렸어요 · 첫 퇴근", "그 밖의 업적 8개". 첫 긴 판에서는 업적이 열 개 넘게 한꺼번에 나온다: 모두 적으면
 * 그 아래의 무기별 피해와 총평이 밀려난다. 좁은 화면에서는 이름이나 열린 것의 중간이 아니라 · 와 쉼표 뒤에서만 줄이 바뀐다
 */
export function achievementSummary(
  ids: readonly AchievementId[],
  rewardName: (u: { char?: CharacterId; stage?: StageId }) => string,
): { unlocks: string[]; others: string } {
  const unlocks: string[] = [];
  const others: string[] = [];
  for (const id of ids) {
    const u = (ACHIEVEMENTS[id] as AchievementDef).unlocks;
    if (u) unlocks.push(`${keep(openedText(rewardName(u)))} · ${keep(ACHIEVEMENTS[id].name)}`);
    else others.push(keep(titleOf(id)));
  }
  const folded = `${unlocks.length > 0 ? '그 밖의 ' : ''}업적 ${others.length}개`;
  return { unlocks, others: others.length > (unlocks.length > 0 ? NAMED_OTHERS : NAMED_ALONE) ? folded : others.join(', ') };
}

/** 받침에 따라 "이" 또는 "가" */
function josa(word: string): string {
  const ch = word.charCodeAt(word.length - 1);
  if (ch < 0xac00 || ch > 0xd7a3) return '이(가)';
  return (ch - 0xac00) % 28 === 0 ? '가' : '이';
}

/** 업적 화면의 한 칸 */
export interface AchievementEntry {
  id: AchievementId;
  done: boolean;
  icon: string;
  name: string;
  desc: string;
  /** 여는 것의 안내 ("🧓 시니어 개발자 열림"). 없으면 빈 문자열 */
  reward: string;
}

/** 업적 화면에 그릴 목록 (정의 순서). 보상의 이름은 main.ts 가 넘긴다 (캐릭터·스테이지 이름과 아이콘) */
export function achievementEntries(p: Progress, rewardName: (u: { char?: CharacterId; stage?: StageId }) => string): AchievementEntry[] {
  return ACHIEVEMENT_IDS.map((id) => {
    const def: AchievementDef = ACHIEVEMENTS[id];
    const done = p.a.has(id);
    return { id, done, icon: def.icon, name: def.name, desc: def.desc, reward: def.unlocks ? `${rewardName(def.unlocks)} 열림` : '' };
  });
}

/** 업적 진행: 이룬 수 / 모두 */
export const achievementProgress = (p: Progress): { done: number; total: number } => ({
  done: ACHIEVEMENT_IDS.filter((id) => p.a.has(id)).length,
  total: ACHIEVEMENT_IDS.length,
});
