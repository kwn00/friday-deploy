import { ADR_TIMES, ENEMIES, FINALE_TIME, STAGES, STAGE_TIME, TICKET_FIRST, boardKind, boardStage, isBoardId, type BoardId, type StageId } from '@friday-deploy/shared';
import type { AchievementId, NextGoal } from './achievements';

/**
 * 이 브라우저의 내 최고 기록과, 그것으로 정하는 결과 화면의 다음 목표, 첫 화면의 최고 기록 한 줄 (1.2.0): localStorage 'best' = {"v":1,"solo-office":{time,kills,level}, ...}.
 * 견주는 규칙은 순위표와 같다 (버틴 시간은 30분까지만 세고, 30분을 버틴 판끼리는 처치 수. leaderboard.ts 의 compareRuns).
 * 서버로 보내지 않고, 판과 순위표에는 아무 영향이 없다.
 * 이 파일은 화면(DOM)을 쓰지 않는다 (단위 테스트에서 검사한다).
 */
export const BEST_KEY = 'best';
const FORMAT = 1;

export interface Best {
  time: number;
  kills: number;
  level: number;
}

const count = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e9 ? Math.floor(v) : null);

function bestOf(v: unknown): Best | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const [time, kills, level] = [count(o.time), count(o.kills), count(o.level)];
  return time === null || kills === null || level === null ? null : { time, kills, level };
}

/** 저장되는 이름: 스테이지를 늘 적는다 ('solo-office'). 순위표의 이름은 첫 스테이지면 스테이지를 뺀 것이라 그대로 쓰지 않는다 */
const slotOf = (board: BoardId): string => `${boardKind(board)}-${boardStage(board)}`;

/** 저장된 값 전체. 망가졌거나 모르는 형식이면 빈 것 */
function readAll(raw: string | null): Record<string, unknown> {
  try {
    const o: unknown = JSON.parse(raw ?? 'null');
    if (typeof o === 'object' && o !== null && !Array.isArray(o) && (o as { v?: unknown }).v === FORMAT) return o as Record<string, unknown>;
  } catch {
    /* 망가진 값 */
  }
  return {};
}

/** 0 보다 크면 a 가 낫다 (순위표와 같은 규칙) */
export function compareBest(a: Best, b: Best): number {
  const cleared = a.time >= STAGE_TIME && b.time >= STAGE_TIME;
  const time = Math.min(a.time, STAGE_TIME) - Math.min(b.time, STAGE_TIME);
  if (time !== 0) return time;
  return a.kills - b.kills || (cleared ? a.time - b.time : 0) || a.level - b.level;
}

/**
 * raw 에 저장된 최고와 이번 기록을 견준다. best: 지금까지의 최고 (없으면 null), save: 새 기록이면 저장할 문자열 (아니면 null).
 * 망가졌거나 모르는 형식이면 처음부터. 다른 스테이지의 기록과, 모르는 칸은 그대로 둔다 (새 스테이지가 있는 버전에서 돌아와도 지워지지 않게)
 */
export function noteBest(raw: string | null, board: BoardId, run: Best): { best: Best | null; save: string | null } {
  const all = readAll(raw);
  if (!isBoardId(board)) return { best: null, save: null };
  const best = bestOf(all[slotOf(board)]);
  const mine = bestOf(run);
  if (!mine || (best && compareBest(mine, best) <= 0)) return { best, save: null };
  return { best, save: JSON.stringify({ ...all, v: FORMAT, [slotOf(board)]: mine }) };
}

/**
 * 첫 화면에 보일 그 스테이지의 혼자 하기 최고: '내 최고 12:34 · 1,234마리'. 없거나 망가졌거나 1분도 못 버틴 것이면 null (그때는 스테이지 설명을 보인다).
 * 같은 스테이지의 함께 하기 기록도 있으면 어느 쪽인지 적는다: 함께 30분을 버틴 사람에게 '내 최고 03:00' 이라고 하지 않게
 */
export function bestLine(raw: string | null, stage: StageId): string | null {
  const all = readAll(raw);
  const solo = bestOf(all[`solo-${stage}`]);
  if (!solo || solo.time < 60) return null;
  return `${bestOf(all[`coop-${stage}`]) ? '혼자' : '내'} 최고 ${clock(solo.time)} · ${comma(solo.kills)}마리`;
}

/** '1분 20초', '45초' */
export function spanText(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  if (m === 0) return `${s}초`;
  return s % 60 === 0 ? `${m}분` : `${m}분 ${s % 60}초`;
}
const clock = (sec: number): string => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
export const comma = (n: number): string => Math.floor(n).toLocaleString('ko-KR');

export interface Goal {
  /** record: 새 기록 / next: 다음에 할 것 */
  kind: 'record' | 'next';
  text: string;
}

/** 내 최고까지 남은 것이 이 비율 안이면 다른 목표보다 먼저 말한다 */
const NEAR_BEST = 0.1;

export interface GoalFacts {
  board: BoardId;
  run: Best;
  /** 이번 판 전까지의 최고 (noteBest) */
  best: Best | null;
  record: boolean;
  /** 내 최고와 견줄 수 있는 판인지 (도중에 합류한 판의 시간은 들어온 뒤부터다) */
  counted: boolean;
  /** 이번 판이 가장 가까이 간 업적 (achievements.ts 의 nextGoal. 남은 것이 30% 안일 때만) */
  near: Pick<NextGoal, 'text' | 'far'> | null;
  /** 이룬 업적 (이번 판의 것까지) */
  done: ReadonlySet<AchievementId>;
  /** 전면 장애까지 이겼다 */
  won: boolean;
}

type Next = Pick<NextGoal, 'text' | 'far'>;
const COUNT = ['', '첫', '두 번째', '세 번째', '네 번째'];
/** n 번째(1부터) 결정의 이름. 맨 뒤는 '마지막 결정' */
const adrName = (n: number): string => `${n === ADR_TIMES.length ? '마지막' : (COUNT[n] ?? `${n}번째`)} 결정`;

/**
 * 이번 판의 시간 바로 다음에 오는 이정표: 조금만 더 버텼으면 무엇을 만났을지. 때와 이름은 규칙의 상수에서 가져온다.
 * 지하실이 열리는 15분은 업적의 목표(nextGoal)가 그 앞의 결정(12분)부터 이미 말하므로 여기에는 없다. 30분을 채웠으면 null
 */
export function milestone(stage: StageId, time: number, done: ReadonlySet<AchievementId>): Next | null {
  const list: [number, string][] = [
    // 첫 결정과 첫 티켓은 아직 본 적 없는 말일 수 있다 (2분도 못 버틴 판): 이름 대신 무엇이 기다리는지
    ...ADR_TIMES.map((at, i): [number, string] => [at, i === 0 ? `${spanText(at)}에 특별한 규칙을 골라요!` : `${spanText(at)}에 ${adrName(i + 1)}!`]),
    [TICKET_FIRST, `${spanText(TICKET_FIRST)}에 보물상자 임무!`],
    [FINALE_TIME, `${spanText(FINALE_TIME)}에 마지막 보스!`],
    [STAGE_TIME, stage === 'basement' ? `${spanText(STAGE_TIME)}이면 지하실에서도 퇴근!` : `${spanText(STAGE_TIME)}이면 퇴근!`],
  ];
  const t = Math.floor(time);
  const next = list.filter(([at]) => at > t).sort((a, b) => a[0] - b[0])[0];
  if (!next) return null;
  const far = (next[0] - t) / next[0];
  // 다음 결정까지 한참 남은 5~8분대: 아직 진화를 못 본 사람에게는 진화가 먼저다 (그 무렵부터 재료가 모인다)
  if (far > FAR && t >= ADR_TIMES[1] && !done.has('first_evo')) return { text: '다음엔 무기를 진화시켜 봐요!', far };
  return { text: `${next[1]} ${spanText(next[0] - t)}만 더`, far };
}
/** 이보다 멀면 '조금만 더' 가 아니다 (업적의 다음 목표와 같은 비율) */
const FAR = 0.3;

/** 30분을 채운 판의 다음 목표: 아직 못 이긴 전면 장애 → 아직 퇴근해 보지 못한 스테이지. 다 했으면 null */
function afterClear(stage: StageId, won: boolean, done: ReadonlySet<AchievementId>): Next | null {
  if (!won && !done.has('outage_down')) return { text: `다음엔 ${ENEMIES.outage.name}를 이기고 퇴근해요`, far: 1 };
  const other = stage === 'office' ? 'basement' : 'office';
  return done.has(`${other}_30`) ? null : { text: `이제 ${STAGES[other].name}에서도 퇴근해 봐요`, far: 1 };
}

/**
 * 결과 화면의 새 기록과 다음 목표. 새 기록이면 그 한 줄과 다음에 할 것 한 줄, 아니면 다음에 할 것 한 줄.
 * 다음에 할 것은 하나만, 가장 가까운 것으로: 새 기록이면 업적과 이정표(milestone) 가운데, 아니면 내 최고와 업적 가운데
 * (내 최고를 못 넘은 판에 이정표를 말하면 이미 여러 번 지난 곳일 수 있다). 견줄 것이 없는 판(도중 합류)은 업적만 본다. 관전만 한 판에는 부르지 않는다
 */
export function goalsOf(o: GoalFacts): Goal[] {
  const { run, best, near } = o;
  const goal = (n: Next | null): Goal[] => (n ? [{ kind: 'next', text: `🎯 ${n.text}` }] : []);
  if (!o.counted) return goal(near);
  const time = Math.floor(run.time);
  const cleared = time >= STAGE_TIME;
  const stage = boardStage(o.board);
  if (o.record || !best) {
    // 몇 초 만에 끝난 첫 판을 기록이라고 추어올리지 않는다
    if (!best && time < 60) return goal(near ?? { text: '다음 판은 1분만 버텨 봐요', far: 1 });
    const step = cleared ? (afterClear(stage, o.won, o.done) ?? { text: `이제 처치 수로 겨뤄요! 다음은 ${comma((Math.floor(run.kills / 1000) + 1) * 1000)}마리`, far: 1 }) : milestone(stage, time, o.done);
    return [
      { kind: 'record', text: best ? `🏆 New high score! ${better(best, run)}` : `🏁 ${STAGES[stage].name} 첫 기록 ${clock(time)}` },
      ...goal(near && (!step || near.far <= step.far) ? near : step),
    ];
  }
  const next = near ?? (cleared ? afterClear(stage, o.won, o.done) : null);
  const left = cleared ? best.kills - run.kills : Math.min(best.time, STAGE_TIME) - time;
  // 시간이 똑같아 처치 수로 진 판: 남은 시간이 0 이라 할 말이 없다
  if (left <= 0) return goal(next ?? { text: '내 최고 기록과 거의 같아요. 한 판만 더!', far: 0 });
  if (next && left / Math.max(1, cleared ? best.kills : Math.min(best.time, STAGE_TIME)) > NEAR_BEST) return goal(next);
  return goal({ text: cleared ? `내 최고 ${comma(best.kills)}마리까지 ${comma(left)}마리 남았어요` : `내 최고 ${clock(best.time)} 까지 ${spanText(left)} 남았어요`, far: 0 });
}

/** 무엇이 나아졌는지: 시간, 시간이 같으면(30분을 채운 판끼리도) 처치 수, 그것도 같으면(레벨이나 몇 초로 이겼다) 이번 기록만 */
function better(best: Best, run: Best): string {
  const cleared = run.time >= STAGE_TIME && best.time >= STAGE_TIME;
  if (!cleared && clock(best.time) !== clock(run.time)) return `${clock(best.time)} → ${clock(run.time)}`;
  if (best.kills !== run.kills) return `${comma(best.kills)} → ${comma(run.kills)}마리`;
  return cleared ? `${comma(run.kills)}마리` : clock(run.time);
}
