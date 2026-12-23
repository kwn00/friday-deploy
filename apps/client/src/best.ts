import { STAGES, STAGE_TIME, boardKind, boardStage, isBoardId, type BoardId } from '@friday-deploy/shared';

/**
 * 이 브라우저의 내 최고 기록 (1.2.0): localStorage 'best' = {"v":1,"solo-office":{time,kills,level}, ...}.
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
  let all: Record<string, unknown> = {};
  try {
    const o: unknown = JSON.parse(raw ?? 'null');
    if (typeof o === 'object' && o !== null && !Array.isArray(o) && (o as { v?: unknown }).v === FORMAT) all = o as Record<string, unknown>;
  } catch {
    /* 망가진 값 */
  }
  if (!isBoardId(board)) return { best: null, save: null };
  const best = bestOf(all[slotOf(board)]);
  const mine = bestOf(run);
  if (!mine || (best && compareBest(mine, best) <= 0)) return { best, save: null };
  return { best, save: JSON.stringify({ ...all, v: FORMAT, [slotOf(board)]: mine }) };
}

/** '1분 20초', '45초' */
export function spanText(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  if (m === 0) return `${s}초`;
  return s % 60 === 0 ? `${m}분` : `${m}분 ${s % 60}초`;
}
const clock = (sec: number): string => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const comma = (n: number): string => Math.floor(n).toLocaleString('ko-KR');

export interface Goal {
  /** record: 새 기록 / next: 다음에 할 것 */
  kind: 'record' | 'next';
  text: string;
}

/** 내 최고까지 남은 것이 이 비율 안이면 업적보다 먼저 말한다 */
const NEAR_BEST = 0.1;

/**
 * 결과 화면의 다음 목표 한 줄. 새 기록이면 그것부터, 아니면 내 최고와 가장 가까운 업적(achievement: 남은 것이 30% 안일 때만 온다) 가운데 하나.
 * 견줄 것이 없는 판(관전, 도중 합류)은 업적만 본다. 할 말이 없으면 null
 */
export function goalOf(o: { board: BoardId; run: Best; best: Best | null; record: boolean; counted: boolean; achievement: string | null }): Goal | null {
  const { run, best } = o;
  if (o.counted && o.record && best) {
    const how = run.time >= STAGE_TIME && best.time >= STAGE_TIME ? `${comma(best.kills)} → ${comma(run.kills)}마리` : `${clock(best.time)} → ${clock(run.time)}`;
    return { kind: 'record', text: `🏆 New high score! ${how}` };
  }
  const next = o.achievement ? { kind: 'next' as const, text: `🎯 ${o.achievement}` } : null;
  if (!o.counted) return next;
  // 몇 초 만에 끝난 첫 판을 기록이라고 추어올리지 않는다
  if (!best && run.time < 60) return next ?? { kind: 'next', text: '🎯 다음 판은 1분만 버텨 봐요' };
  if (!best) return next ?? { kind: 'record', text: `🏁 ${STAGES[boardStage(o.board)].name} 첫 기록 ${clock(run.time)}` };
  const cleared = run.time >= STAGE_TIME;
  const left = cleared ? best.kills - run.kills : best.time >= STAGE_TIME ? STAGE_TIME - run.time : best.time - run.time;
  // 시간이 똑같아 처치 수로 진 판: 남은 시간이 0 이라 할 말이 없다
  if (left <= 0) return next ?? { kind: 'next', text: '🎯 내 최고 기록과 거의 같아요. 한 판만 더!' };
  if (next && left / Math.max(1, cleared ? best.kills : Math.min(best.time, STAGE_TIME)) > NEAR_BEST) return next;
  return {
    kind: 'next',
    text: cleared ? `🎯 내 최고 ${comma(best.kills)}마리까지 ${comma(left)}마리 남았어요` : `🎯 내 최고 ${clock(best.time)} 까지 ${spanText(left)} 남았어요`,
  };
}
