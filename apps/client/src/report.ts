import {
  ADR_IDS,
  ADR_TIMES,
  DEALT_IDS,
  ENEMIES,
  ENEMY_IDS,
  EVOLUTIONS,
  HAZARD_KINDS,
  STAGE_TIME,
  UPGRADES,
  WEAPON_IDS,
  evolutionOf,
  isWeapon,
  type DealtId,
  type EnemyId,
  type HazardKind,
  type Postmortem,
  type UpgradeId,
  type WeaponId,
} from '@friday-deploy/shared';
import { spanText } from './best';

/**
 * 장애 회고 (1.2.0): 서버가 over 에 실어 준 report 의 모양을 확인하고, 화면에 적을 것(원인, 무기별 비율, 총평)을 계산한다.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다). 그리는 것은 report-screen.ts.
 */

/* ───────────── 모양 확인 ───────────── */

const MINUTES = STAGE_TIME / 60;
/** 수의 상한: 이보다 크면 셈이 깨진 값이다 (30분 판의 피해 합은 수백만이다) */
const HUGE = 1e12;
/** 시각(초)의 상한: 30분을 넘겨도 월요일 아침이 곧 끝낸다 */
const LATE = STAGE_TIME * 4;

const num = (v: unknown, max = HUGE): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max;
const index = (v: unknown, count: number, min = 0): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v < count;

/** [번호, 수] 들 가운데 모양이 맞는 것만. 배열이 아니거나 목록보다 길면 통째로 버린다 */
function pairs(raw: unknown, ids: number, limit: number, max: number, ok: (i: number) => boolean = () => true): [number, number][] | undefined {
  if (!Array.isArray(raw) || raw.length > limit) return undefined;
  const out: [number, number][] = [];
  const seen = new Set<number>();
  for (const row of raw as unknown[]) {
    if (!Array.isArray(row) || row.length !== 2) continue;
    const [i, v] = row as [unknown, unknown];
    if (!index(i, ids) || !num(v, max) || !ok(i) || seen.has(i)) continue;
    seen.add(i);
    out.push([i, v]);
  }
  return out;
}

/** 번호의 범위, 유한한 수, 길이를 확인하고 어긋난 칸만 뺀다. 남는 것이 없으면 null */
export function parseReport(raw: unknown): Partial<Postmortem> | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const out: Partial<Postmortem> = {};
  const dealt = pairs(o.dealt, DEALT_IDS.length, DEALT_IDS.length, HUGE);
  if (dealt) out.dealt = dealt.filter(([, hp]) => hp > 0).sort((a, b) => b[1] - a[1]);
  const k = o.killer;
  if (Array.isArray(k) && k.length === 2 && index(k[0], ENEMY_IDS.length, -1) && index(k[1], HAZARD_KINDS.length + 1) && !(k[0] === -1 && k[1] === 0)) out.killer = [k[0], k[1]];
  if (num(o.taken)) out.taken = o.taken;
  if (num(o.lastTen) && num(o.taken) && o.lastTen <= o.taken) out.lastTen = o.lastTen;
  if (Array.isArray(o.pace) && o.pace.length <= MINUTES && o.pace.every((v) => num(v, 1e6))) out.pace = (o.pace as number[]).map(Math.floor);
  const evo = pairs(o.evo, WEAPON_IDS.length, EVOLUTIONS.length, LATE, (i) => evolutionOf(WEAPON_IDS[i]!) !== undefined);
  if (evo) out.evo = evo;
  const adr = pairs(o.adr, ADR_IDS.length, ADR_TIMES.length, LATE);
  if (adr) out.adr = adr;
  const u = o.outage;
  if (Array.isArray(u) && u.length === 2 && num(u[0], LATE) && num(u[1], LATE) && (u[1] === 0 || u[1] >= u[0])) out.outage = [u[0], u[1]];
  if (num(o.tickets, 100) && Number.isInteger(o.tickets)) out.tickets = o.tickets;
  return Object.keys(out).length > 0 ? out : null;
}

/* ───────────── 원인 ───────────── */

/** 쓰러뜨린 것마다 한 줄. 다음에 만났을 때 알아보게, 짧고 쉬운 말로 */
export const ENEMY_WHY: Record<EnemyId, string> = {
  bug: '작은 버그도 모이면 장애가 돼요',
  null_ptr: '아무것도 없는 곳을 가리켰어요',
  merge_conflict: '둘이서 같은 줄을 고쳤어요',
  mem_leak: '조금씩 새던 메모리가 바닥났어요',
  legacy_code: '아무도 안 건드리던 코드를 건드렸어요',
  bug_red: '빨간 경고를 그냥 넘겼어요',
  off_by_one: '딱 하나가 모자랐어요',
  typo: '글자 하나가 틀렸어요',
  merge_hell: '미뤄 둔 머지가 한꺼번에 왔어요',
  tech_debt: '미뤄 둔 이자를 한 번에 냈어요',
  flaky_test: '다시 돌리면 될 줄 알았어요',
  bug_swarm: '하나를 고치니 열이 나왔어요',
  boss_bug: '재현율 100% 버그였어요',
  spaghetti: '어디서 부르는지 아무도 몰랐어요',
  god_class: '혼자서 모든 일을 하던 클래스였어요',
  monolith: '하나가 넘어지니 다 넘어졌어요',
  monday: '월요일은 아무도 못 막아요',
  dead_code: '지운 줄 알았던 코드가 살아 있었어요',
  goto: '어디로 튈지 아무도 몰랐어요',
  commented_out: '언젠가 쓰려고 남겨 둔 코드였어요',
  magic_number: '왜 42 인지 아무도 몰랐어요',
  deprecated: '쓰지 말라고 적혀 있었어요',
  cobol: '고칠 줄 아는 분은 퇴직했어요',
  todo_swarm: '나중에 하려던 일이 몰려왔어요',
  mainframe: '너무 오래 켜 둔 기계였어요',
  y2k: '아직 1999년인 줄 알았어요',
  stack_trace: '에러가 에러를 불렀어요',
  oom: '메모리가 모자랐어요',
  outage: '모두가 깨어난 밤이었어요',
};
const ALERT_WHY = '알림을 하나씩 끄다가 놓쳤어요';

type Attack = 'touch' | HazardKind;

/** 공격 종류마다 피하는 법 한 줄 */
export const DODGE: Record<Attack, string> = {
  touch: '둘러싸이기 전에 버그가 적은 쪽으로 빠져나가요',
  blast: '붉은 원이 다 차기 전에 밖으로 걸어 나와요',
  lane: '붉은 줄은 앞이 아니라 옆으로 비켜요',
  wave: '퍼지는 고리는 빈틈으로 지나가요',
  ball: '탄은 옆으로 한 걸음이면 지나가요',
  sweep: '광선이 도는 쪽으로 같이 돌거나 멀어져요',
  pool: '붉은 웅덩이에 서 있지 말고 바로 나와요',
};
/** 월요일 아침은 피하는 것이 아니라 오지 않게 하는 것이다 */
const MONDAY_TIP = '28분의 전면 장애를 쓰러뜨리면 월요일이 안 와요';

const ATTACK_NAME: Record<HazardKind, string> = { blast: '폭발', lane: '돌진', wave: '충격파', ball: '탄', sweep: '광선', pool: '웅덩이' };
/** 같은 띠라도 달려드는 것이 아니라 줄을 긋는 공격이 있다 */
const NAMED: Partial<Record<EnemyId, Partial<Record<HazardKind, string>>>> = {
  spaghetti: { lane: '꼬인 호출' },
  mainframe: { lane: '천공 카드' },
  outage: { lane: '도미노', blast: '알림 폭주' },
};

/** 한글로 끝나면 붙이고, 아니면 띄운다: '머지 지옥의', 'God Class 의' */
const join = (name: string, tail: string): string => `${name}${/[가-힣]$/.test(name) ? '' : ' '}${tail}`;

export interface Cause {
  /** '원인: God Class 의 돌진 · 6분 14초' */
  head: string;
  why: string;
  tip: string;
}

/**
 * 내가 쓰러진 때 (게임 시간, 초). 혼자 하는 판과 마지막에 쓰러진 사람은 판이 끝난 때와 같다. 함께 하는 판에서 먼저 쓰러진 사람은 화면이 본 때(fell)이고,
 * 쓰러진 뒤에 새로고침해서 보지 못했으면 null: 판이 끝난 때를 쓰러진 때라고 적지 않는다
 */
export function fellAt(solo: boolean, fell: number | null, time: number): number | null {
  return solo || (fell !== null && Math.abs(fell - time) < 1.5) ? time : fell;
}

/** 무엇에 쓰러졌는지. 쓰러지지 않았거나(이긴 판, 배포로 끝난 판) 모르면 null. time: 쓰러진 때(초). 모르면 null: 시각은 빼고 적는다 */
export function causeOf(killer: Postmortem['killer'], time: number | null): Cause | null {
  if (!killer) return null;
  const how: Attack = killer[1] === 0 ? 'touch' : HAZARD_KINDS[killer[1] - 1]!;
  const enemy = killer[0] < 0 ? null : ENEMY_IDS[killer[0]]!;
  const what = enemy === null ? '장애 알림' : how === 'touch' ? join(ENEMIES[enemy].name, '에 닿음') : `${join(ENEMIES[enemy].name, '의')} ${NAMED[enemy]?.[how] ?? ATTACK_NAME[how]}`;
  return { head: `원인: ${what}${time === null ? '' : ` · ${spanText(time)}`}`, why: enemy === null ? ALERT_WHY : ENEMY_WHY[enemy], tip: enemy === 'monday' ? MONDAY_TIP : DODGE[how] };
}

/* ───────────── 무기별 피해 ───────────── */

export interface DealtRow {
  icon: string;
  name: string;
  hp: number;
  /** 모두의 합에서 차지하는 몫 (0~1) */
  share: number;
  /** 가장 많이 일한 것 */
  mvp: boolean;
  evolved: boolean;
  /** 재료와 합친 진화면 재료의 이름들 (아니면 빈 문자열) */
  from: string;
}

const EXTRA: Record<Exclude<DealtId, WeaponId>, { icon: string; name: string }> = {
  event_queue: { icon: '📨', name: '이벤트 큐' },
  gc: { icon: '🗑️', name: '가비지 컬렉션' },
};

/** 막대의 수. 나머지는 '그 밖' 한 줄 */
export const DEALT_ROWS = 6;

/**
 * 많이 깎은 것부터. 진화한 무기는 재료가 하던 일까지 한 줄로 합친다: 재료를 키운 것이 진화한 무기의 일이다.
 * 아직 진화하지 않은 판이면(결과에 진화한 무기가 없으면) 재료는 저마다 한 줄이다. evo: 진화한 무기의 번호들
 */
export function dealtRows(dealt: Postmortem['dealt'], evo: Postmortem['evo'] = [], limit = DEALT_ROWS): DealtRow[] {
  const total = dealt.reduce((sum, [, hp]) => sum + hp, 0);
  if (!(total > 0)) return [];
  const done = new Set<DealtId>([...evo.map(([i]) => WEAPON_IDS[i]!), ...dealt.map(([i]) => DEALT_IDS[i]!).filter((id) => id !== 'event_queue' && id !== 'gc' && evolutionOf(id))]);
  const into = new Map<DealtId, WeaponId>();
  for (const e of EVOLUTIONS) if (done.has(e.id)) for (const f of e.from) into.set(f, e.id);
  const sums = new Map<DealtId, { hp: number; from: string[] }>();
  for (const [i, hp] of dealt) {
    const id = DEALT_IDS[i]!;
    const key = into.get(id) ?? id;
    const row = sums.get(key) ?? { hp: 0, from: [] };
    row.hp += hp;
    if (key !== id) row.from.push(UPGRADES[id as WeaponId].name);
    sums.set(key, row);
  }
  const rows = [...sums]
    .sort((a, b) => b[1].hp - a[1].hp)
    .map(([id, { hp, from }], i): DealtRow => {
      const def = id === 'event_queue' || id === 'gc' ? EXTRA[id] : UPGRADES[id];
      return { icon: def.icon, name: def.name, hp, share: hp / total, mvp: i === 0, evolved: id !== 'event_queue' && id !== 'gc' && evolutionOf(id) !== undefined, from: from.join(', ') };
    });
  if (rows.length <= limit) return rows;
  const rest = rows.slice(limit).reduce((sum, r) => sum + r.hp, 0);
  return [...rows.slice(0, limit), { icon: '➕', name: '그 밖', hp: rest, share: rest / total, mvp: false, evolved: false, from: '' }];
}

/** 큰 수를 짧게: 9,999 → '9,999', 124,000 → '12.4만', 3,400,000 → '340만', 1.2억 */
export function shortNumber(v: number): string {
  const n = Math.max(0, Math.round(Number.isFinite(v) ? v : 0));
  // 자르는 자리에서 올림으로 단위가 바뀌지 않게 (99,999 는 '10만' 이 맞고 '10.0만' 은 아니다)
  const cut = (unit: number, tail: string): string => {
    const x = n / unit;
    return `${x >= 99.95 ? Math.round(x).toLocaleString('ko-KR') : String(Math.round(x * 10) / 10)}${tail}`;
  };
  return n < 1e4 ? n.toLocaleString('ko-KR') : n < 99_995_000 ? cut(1e4, '만') : cut(1e8, '억');
}

/** 비율: 0 보다 큰데 0% 라고 적지 않는다 */
export const percent = (share: number): string => (share > 0 && share < 0.005 ? '<1%' : `${Math.round(share * 100)}%`);

/* ───────────── 분마다 처치 ───────────── */

export interface PaceBar {
  minute: number;
  kills: number;
  /** 가장 많이 잡은 분을 1 로 한 높이 (0~1) */
  h: number;
  /** 그 분에 있었던 일: 결전 🚨, 진화 ✨, 결정 📜 (큰 것부터) */
  marks: string[];
  /** 판이 여기까지 왔는지 (남은 분은 빈 자리로 그린다: 30분까지 얼마나 남았는지 보인다) */
  lived: boolean;
}

/** time: 이 사람이 본 판의 시간(초). 회고에 없으면 빈 배열 */
export function paceBars(r: Partial<Postmortem>, time: number): PaceBar[] {
  if (!r.pace || r.pace.length === 0) return [];
  const top = Math.max(1, ...r.pace);
  const minute = (sec: number): number => Math.min(MINUTES - 1, Math.floor(sec / 60));
  const marks: string[][] = Array.from({ length: MINUTES }, () => []);
  if (r.outage) marks[minute(r.outage[0])]!.push('🚨');
  for (const [, sec] of r.evo ?? []) if (!marks[minute(sec)]!.includes('✨')) marks[minute(sec)]!.push('✨');
  for (const [, sec] of r.adr ?? []) if (!marks[minute(sec)]!.includes('📜')) marks[minute(sec)]!.push('📜');
  // 시간을 모르거나 짧게 왔어도(도중 합류는 들어온 뒤부터 센다) 처치가 있는 분까지는 지나온 것이다
  const last = Math.max(minute(Math.max(0, time - 0.001)), r.pace.length - 1);
  return marks.map((m, i) => ({ minute: i, kills: r.pace![i] ?? 0, h: (r.pace![i] ?? 0) / top, marks: m, lived: i <= last }));
}

/* ───────────── 총평 ───────────── */

/** 한 판을 한 줄로. 눈에 띄는 것부터 하나만 고른다. 할 말이 없으면 null */
export function verdictOf(r: Partial<Postmortem>, up: Partial<Record<UpgradeId, number>>, o: { won: boolean; time: number }): string | null {
  if (o.won && r.outage && r.outage[1] > 0) return `전면 장애를 ${spanText(r.outage[1] - r.outage[0])} 만에 되돌렸어요: 롤백 성공`;
  const taken = r.taken ?? 0;
  if (r.taken === 0 && o.time >= 60) return '한 대도 맞지 않았어요: 무결점 배포';
  const rows = dealtRows(r.dealt ?? [], r.evo, DEALT_IDS.length);
  // 무기가 하나뿐인 판은 한 무기가 다 하는 것이 당연하다
  if (rows.length >= 2 && rows[0]!.share >= 0.6) return `한 무기가 ${Math.floor(rows[0]!.share * 10) * 10}% 넘게 일했어요: 버스 팩터\u00a01`;
  // 1분도 안 된 판은 받은 피해가 거의 모두 마지막 10초의 것이다
  if (r.killer && o.time >= 60 && taken > 0 && (r.lastTen ?? 0) >= taken / 2) return '받은 피해의 절반이 마지막 10초에: 갑작스러운 장애';
  const raw = (Object.keys(up) as UpgradeId[]).filter((id) => Object.hasOwn(UPGRADES, id) && isWeapon(id) && !evolutionOf(id) && up[id] === 1).length;
  if (raw >= 2) return `고치지 않은 무기 ${raw}개: 기술 부채`;
  if (o.time >= 600 && r.evo && r.evo.length === 0) return '진화 없이 버텼어요: 레거시 유지보수';
  if (rows.length >= 4 && rows[0]!.share < 0.35) return '무기들이 고르게 일했어요: 건강한 팀';
  return null;
}
